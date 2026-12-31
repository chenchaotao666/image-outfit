"""Parallel page runner. Preview by default; --apply backs up and overwrites images."""
import argparse
from concurrent.futures import ThreadPoolExecutor, wait, FIRST_COMPLETED
from datetime import datetime
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import threading
import time

PROJECT = Path(__file__).resolve().parents[1]
IMAGE_SUFFIXES = {'.jpg', '.jpeg', '.png'}


class PageProgress:
    """One shared console line for every active worker; caller holds the lock."""
    def __init__(self, stream=None):
        self.stream = stream if stream is not None else sys.stdout
        self.active = {}
        self.previous_width = 0

    def update(self, page, completed, total):
        self.active[page] = (completed, total)
        self.render()

    def remove(self, page):
        self.active.pop(page, None)
        if self.active:
            self.render()

    def render(self):
        text = ' | '.join(f'{page}:{done}/{total}'
                          for page, (done, total) in sorted(self.active.items()))
        width = max(1, shutil.get_terminal_size((120, 24)).columns - 1)
        if len(text) > width:
            text = text[:max(0, width-3)] + '.' * min(3, width)
        padding = max(0, min(self.previous_width, width) - len(text))
        self.stream.write('\r' + text + ' ' * padding)
        self.stream.flush()
        self.previous_width = len(text)

    def close(self):
        if self.previous_width:
            self.stream.write('\n')
            self.stream.flush()


def page_number(value):
    match = re.fullmatch(r'(?:page-)?(\d+)', value)
    if not match or int(match[1]) < 1:
        raise argparse.ArgumentTypeError('Use a positive page number or page-00001')
    return int(match[1])


def discover(root, start, end, limit=None):
    pages = []
    for path in root.iterdir():
        match = re.fullmatch(r'page-(\d+)', path.name)
        if not path.is_dir() or not match:
            continue
        number = int(match[1])
        if number < start or (end is not None and number > end):
            continue
        count = sum(p.is_file() and p.suffix.lower() in IMAGE_SUFFIXES for p in path.iterdir())
        if count:
            pages.append((number, path, min(count, limit) if limit else count))
    return [(path, count) for _, path, count in sorted(pages)]


def duration(seconds):
    if seconds is None:
        return '--'
    seconds = int(seconds)
    return f'{seconds//3600:02d}:{seconds//60%60:02d}:{seconds%60:02d}'


def terminate_worker(child):
    if child.poll() is not None:
        return
    if os.name == 'nt':
        # Windows venv python.exe may launch a second interpreter: stop the tree.
        subprocess.run(['taskkill', '/PID', str(child.pid), '/T', '/F'],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       creationflags=subprocess.CREATE_NO_WINDOW)
    else:
        child.terminate()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('directory', nargs='?', type=Path, default=PROJECT / 'images/musinsa')
    parser.add_argument('--start-page', type=page_number, default=1, help='Inclusive: 52 or page-00052')
    parser.add_argument('--end-page', type=page_number, help='Optional inclusive end page')
    parser.add_argument('--workers', type=int, default=4, help='Concurrent pages (default 4)')
    parser.add_argument('--threads', type=int, default=2, help='Model CPU threads per worker (default 2)')
    parser.add_argument('--limit-per-page', type=int, help='Only process first N images in each selected page')
    parser.add_argument('--progress-every', type=int, default=1, help='Write detailed file progress every N images to the log file')
    parser.add_argument('--apply', action='store_true', help='Back up and overwrite; otherwise generate previews')
    parser.add_argument('--model', type=Path, default=PROJECT / 'models/vision/lama_fp32.onnx')
    args = parser.parse_args()
    if min(args.workers, args.threads, args.progress_every) < 1 or (args.limit_per_page is not None and args.limit_per_page < 1):
        parser.error('workers, threads, progress-every and limit-per-page must be positive')
    if args.end_page is not None and args.end_page < args.start_page:
        parser.error('end-page must be >= start-page')
    root = args.directory.resolve()
    if not root.is_dir():
        parser.error(f'Not a directory: {root}')
    if not args.model.is_file():
        parser.error('Model missing. Run scripts/setup-logo-model.py first')
    pages = discover(root, args.start_page, args.end_page, args.limit_per_page)
    if not pages:
        parser.error('No images found in the selected page range')
    total = sum(count for _, count in pages)
    lock = threading.Lock()
    stop = threading.Event()
    processes = set()
    counters = dict(processed=0, already_done=0, failed=0, ai_removed=0, pages_done=0, pages_failed=0)
    started = time.monotonic()
    log_dir = root.with_name('musinsa-data') if root == PROJECT / 'images/musinsa' else root
    log_dir.mkdir(exist_ok=True)
    log_path = log_dir / f'.logo-batch-{datetime.now():%Y%m%d-%H%M%S}-{os.getpid()}.log'
    log = log_path.open('w', encoding='utf-8')
    display = PageProgress()

    def emit(message):
        log.write(message + '\n')
        log.flush()

    def progress():
        done = counters['processed'] + counters['already_done'] + counters['failed']
        elapsed = time.monotonic() - started
        eta = elapsed / done * (total - done) if done else None
        return (f'[{done}/{total} {done/total:.1%}] pages={counters["pages_done"]}/{len(pages)} '
                f'ok={counters["processed"]} skip={counters["already_done"]} '
                f'fail={counters["failed"]} AI={counters["ai_removed"]} '
                f'elapsed={duration(elapsed)} ETA={duration(eta)}')

    def run_page(path, count):
        if stop.is_set():
            return
        command = [sys.executable, '-u', str(PROJECT / 'scripts/remove-musinsa-logo.py'), str(path),
                   '--threads', str(args.threads), '--model', str(args.model.resolve()), '--progress-json',
                   '--limit', str(count)]
        if args.apply:
            command.append('--apply')
        completed = 0
        child = None
        try:
            with lock:
                if stop.is_set():
                    return
                emit(f'START {path.name} images={count}')
                display.update(path.name, 0, count)
                env = dict(os.environ, PYTHONIOENCODING='utf-8', OPENBLAS_NUM_THREADS='1', OMP_NUM_THREADS=str(args.threads))
                child = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                         text=True, encoding='utf-8', errors='replace', env=env,
                                         creationflags=subprocess.CREATE_NEW_PROCESS_GROUP if os.name == 'nt' else 0)
                processes.add(child)
            for line in child.stdout:
                try:
                    event = json.loads(line)
                except ValueError:
                    with lock:
                        emit(f'{path.name}: {line.rstrip()}')
                    continue
                if event.get('type') != 'image':
                    continue
                status = event['status']
                with lock:
                    completed += 1
                    counters[status] += 1
                    counters['ai_removed'] += int(event.get('ai_removed', False))
                    display.update(path.name, completed, count)
                    done = counters['processed'] + counters['already_done'] + counters['failed']
                    if done % args.progress_every == 0 or status == 'failed':
                        emit(f'{progress()} | {path.name} {completed}/{count} {status} '
                             f'{event["file"]} {event.get("error", "")}')
            code = child.wait()
            with lock:
                if not stop.is_set():
                    counters['failed'] += max(0, count - completed)
                    counters['pages_done'] += 1
                    counters['pages_failed'] += int(code != 0 or completed != count)
                    emit(f'{progress()} | END {path.name} exit={code}')
        except Exception as exc:
            with lock:
                if not stop.is_set():
                    counters['failed'] += max(0, count - completed)
                    counters['pages_done'] += 1
                    counters['pages_failed'] += 1
                    emit(f'{progress()} | ERROR {path.name}: {exc}')
        finally:
            if child is not None:
                if child.poll() is None:
                    terminate_worker(child)
                    child.wait()
                child.stdout.close()
                with lock:
                    processes.discard(child)
            with lock:
                display.remove(path.name)

    emit(f'Mode={"OVERWRITE" if args.apply else "PREVIEW"} root={root} '
         f'pages={len(pages)} images={total} range={pages[0][0].name}..{pages[-1][0].name} '
         f'workers={args.workers} threads/worker={args.threads}\nLog: {log_path}')
    pool = ThreadPoolExecutor(max_workers=args.workers)
    pending = set()
    iterator = iter(pages)

    def submit_next():
        item = next(iterator, None)
        if item is not None:
            pending.add(pool.submit(run_page, *item))

    interrupted = False
    try:
        for _ in range(args.workers):
            submit_next()
        last_heartbeat = time.monotonic()
        while pending:
            finished, _ = wait(pending, timeout=1, return_when=FIRST_COMPLETED)
            for future in finished:
                pending.remove(future)
                future.result()
                submit_next()
            if time.monotonic() - last_heartbeat >= 15:
                with lock:
                    emit(progress() + ' | RUNNING')
                last_heartbeat = time.monotonic()
    except KeyboardInterrupt:
        interrupted = True
        with lock:
            stop.set()
            emit('STOP requested. Rerun the same command to resume.')
            for child in list(processes):
                if child.poll() is None:
                    terminate_worker(child)
    finally:
        pool.shutdown(wait=True, cancel_futures=True)
        display.close()
        summary = dict(counters, total=total, interrupted=interrupted, elapsed_seconds=round(time.monotonic()-started, 1))
        emit('SUMMARY ' + json.dumps(summary))
        log.close()
    return 130 if interrupted else (1 if counters['failed'] or counters['pages_failed'] else 0)


if __name__ == '__main__':
    raise SystemExit(main())
