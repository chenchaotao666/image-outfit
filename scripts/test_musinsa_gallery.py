import importlib.util, io, json, sys, tempfile, threading, unittest, subprocess
from pathlib import Path
from unittest.mock import patch
import requests
from PIL import Image
from musinsa_storage import delete_image, deleted_ids, image_id, storage_lock

def load(name,filename):
    spec=importlib.util.spec_from_file_location(name,Path(__file__).with_name(filename));module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module
gallery=load('gallery','serve-musinsa-gallery.py')
downloader=load('downloader','download-musinsa-all.py')

class GalleryTests(unittest.TestCase):
    def test_replaced_images_get_new_urls_and_no_store(self):
        import os
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);folder=root/'page-00001';folder.mkdir()
            name='musinsa-'+image_id('cache-test')+'.jpg';path=folder/name
            Image.new('RGB',(20,30),'black').save(path)
            before=path.stat().st_mtime_ns
            server=gallery.create_server(root,0);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            base=f'http://127.0.0.1:{server.server_port}'
            try:
                first=requests.get(base+'/api/images?page=1').json()['images'][0]
                image=requests.get(base+'/'+first['filename']+'?v='+first['version'])
                self.assertEqual(image.headers['Cache-Control'],'no-store')
                Image.new('RGB',(20,30),'white').save(path)
                os.utime(path,ns=(before+1000000000,before+1000000000))
                second=requests.get(base+'/api/images?page=1').json()['images'][0]
                self.assertNotEqual(first['version'],second['version'])
                replaced=requests.get(base+'/'+second['filename']+'?v='+second['version'])
                self.assertEqual(replaced.content,path.read_bytes())
                self.assertNotEqual(image.content,replaced.content)
                self.assertIn('encodeURIComponent(item.version)',requests.get(base+'/pages/gallery-00001.html').text)
            finally:server.shutdown();server.server_close();thread.join()

    def test_network_eof_waits_then_recovers(self):
        import ssl, urllib.error
        with tempfile.TemporaryDirectory() as temp:
            waits=[]
            failure=urllib.error.URLError(ssl.SSLEOFError('unexpected EOF'))
            with patch.object(downloader,'ROOT',Path(temp)),patch.object(downloader,'fetch',side_effect=[failure,b'{"data":{}}']),patch.object(downloader.time,'sleep'):
                result=downloader.fetch_page('https://content.musinsa.com/test',lambda *args:waits.append(args))
            self.assertEqual(result,b'{"data":{}}');self.assertEqual(waits[0][1:],(1,30))
    def test_pause_during_network_wait(self):
        import urllib.error
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            def waiting(*args):(root/'STOP').touch()
            with patch.object(downloader,'ROOT',root),patch.object(downloader,'fetch',side_effect=urllib.error.URLError('offline')):
                with self.assertRaises(downloader.DownloadPaused):downloader.fetch_page('https://content.musinsa.com/test',waiting)
    def test_access_denied_does_not_retry_forever(self):
        with tempfile.TemporaryDirectory() as temp:
            with patch.object(downloader,'ROOT',Path(temp)),patch.object(downloader,'fetch',side_effect=PermissionError('HTTP 403')) as fetch:
                with self.assertRaises(PermissionError):downloader.fetch_page('https://content.musinsa.com/test',lambda *args:None)
                self.assertEqual(fetch.call_count,1)
    def test_cross_process_lock_waits_without_reading_locked_byte(self):
        with tempfile.TemporaryDirectory() as temp:
            code="import sys;from musinsa_storage import storage_lock;print('ready',flush=True);\nwith storage_lock(sys.argv[1]): print('acquired',flush=True)"
            with storage_lock(Path(temp)):
                process=subprocess.Popen([sys.executable,'-u','-c',code,temp],cwd=Path(__file__).parent,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
                self.assertEqual(process.stdout.readline().strip(),'ready')
                # The child has entered the lock routine before the parent releases it.
                import time
                time.sleep(.2)
                self.assertIsNone(process.poll())
            out,err=process.communicate(timeout=10)
            self.assertEqual(process.returncode,0,err);self.assertIn('acquired',out)
    def test_batch_delete_validation_and_partial_failure(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);folder=root/'page-00001';folder.mkdir()
            names=['page-00001/musinsa-'+image_id(str(i))+'.jpg' for i in range(3)]
            for name in names[:2]:Image.new('RGB',(100,150)).save(root/name)
            server=gallery.create_server(root,0);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            base=f'http://127.0.0.1:{server.server_port}'
            headers={'X-Gallery-Token':server.RequestHandlerClass.keywords['token'],'Origin':base}
            try:
                self.assertEqual(requests.post(base+'/api/delete-batch',json={'filenames':names}).status_code,403)
                invalid=requests.post(base+'/api/delete-batch',json={'filenames':[names[0],'../outside.jpg']},headers=headers)
                self.assertEqual(invalid.status_code,400);self.assertTrue((root/names[0]).exists())
                response=requests.post(base+'/api/delete-batch',json={'filenames':names+[names[0]]},headers=headers)
                self.assertEqual(response.status_code,200)
                self.assertEqual(len(response.json()['deleted']),2);self.assertEqual(len(response.json()['failed']),1)
                self.assertFalse((root/names[0]).exists());self.assertFalse((root/names[1]).exists())
                self.assertEqual(len(deleted_ids(root)),2)
            finally:server.shutdown();server.server_close();thread.join()
    def test_http_delete_and_reject_unauthorized_paths(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);name='musinsa-'+image_id('test-image')+'.jpg'
            for page in (1,2):
                folder=root/f'page-{page:05}';folder.mkdir();Image.new('RGB',(100,150)).save(folder/name)
            server=gallery.create_server(root,0);thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
            base=f'http://127.0.0.1:{server.server_port}'
            try:
                data={'filename':'page-00001/'+name}
                self.assertEqual(requests.post(base+'/api/delete',json=data).status_code,403)
                self.assertEqual(len(requests.get(base+'/api/images?page=1').json()['images']),1)
                token=server.RequestHandlerClass.keywords['token'];headers={'X-Gallery-Token':token,'Origin':base}
                self.assertEqual(requests.post(base+'/api/delete',json={'filename':'../outside.jpg'},headers=headers).status_code,400)
                wrong=dict(headers,Origin='https://example.com')
                self.assertEqual(requests.post(base+'/api/delete',json=data,headers=wrong).status_code,403)
                response=requests.post(base+'/api/delete',json=data,headers=headers)
                self.assertEqual(response.status_code,200);self.assertEqual(response.json()['removed_copies'],2)
                self.assertFalse((root/data['filename']).exists())
                self.assertEqual(requests.get(base+'/api/images?page=1').json()['images'],[])
                self.assertIn(image_id('test-image'),deleted_ids(root))
            finally:server.shutdown();server.server_close();thread.join()
    def test_resume_skips_deleted_image(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);folder=root/'page-00001';folder.mkdir();key='123-456';name='musinsa-'+image_id(key)+'.jpg'
            Image.new('RGB',(100,150)).save(folder/name);delete_image(root,'page-00001/'+name)
            doc={'data':{'list':[{'contents':[{'type':'SNAP','id':'123','medias':[{'id':'456','type':'IMAGE','path':'https://image.msscdn.net/test.jpg'}]}],'links':{}}]}}
            calls=[]
            def fetch(url,kind):
                calls.append(kind)
                if kind!='api':raise AssertionError('Deleted image downloaded again')
                return json.dumps(doc).encode()
            with patch.object(downloader,'ROOT',root),patch.object(downloader,'fetch',fetch),patch.object(sys,'argv',['download','--workers','12']),patch.object(downloader.time,'sleep'):
                downloader.main()
            self.assertEqual(calls,['api'])
            self.assertEqual(json.loads((folder/'downloads.json').read_text('utf-8'))['images'][0]['status'],'deleted')
            self.assertFalse((folder/name).exists())

if __name__=='__main__':unittest.main()
