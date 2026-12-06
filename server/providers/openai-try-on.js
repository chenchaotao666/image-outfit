const { ApiError, image } = require('../contract');
const { EnvHttpProxyAgent } = require('undici');
let proxyAgent;

async function generateTryOn(input, settings, request = fetch) {
  const subject = {auto:'an adult fashion model', male:'an adult male fashion model', female:'an adult female fashion model',custom:'the person in the first image'}[input.model];
  const firstDetail = 1 + Number(Boolean(input.personPhoto)) + Number(Boolean(input.board));
  const items = (input.items || []).map(({imageIndex,name,category,subcategory})=>({
    reference:firstDetail+imageIndex, name, category, subcategory
  }));
  const bags = items.filter(item=>[item.category,item.subcategory,item.name].some(value=>/包袋|包包|包$|背包|手提包|单肩包|托特包|handbag|backpack|shoulder bag|tote bag/i.test(value)));
  const prompt = [
    'Create one photorealistic full-length studio fashion photograph of ' + subject + ' wearing the selected outfit.',
    input.scene ? 'Set the pose and styling for this occasion: ' + input.scene + '.' : '',
    input.personPhoto ? 'Image 1 is the wearer identity reference only. Preserve their facial likeness, hairstyle, skin tone, build and proportions. Disregard clothing, accessories, handheld objects and background in image 1. Use only the subsequent images to determine the selected outfit.' : '',
    input.board ? 'Image ' + (input.personPhoto ? '2' : '1') + ' is an outfit overview. The following images are detail references for the same outfit.' : 'An outfit reference may be a collage. Use all featured garments and accessories shown in the outfit references.',
    'Treat only the featured outfit pieces as selected. If a reference contains a person, ignore incidental styling props and background objects.',
    items.length ? 'Required selected outfit inventory (reference numbers are one-based): ' + JSON.stringify(items) + '. Include each selected item in the final outfit.' : '',
    bags.length ? 'Mandatory selected bag from reference image(s) ' + bags.map(item=>item.reference).join(', ') + '. Pose the model carrying the referenced bag naturally by its handle or strap, fully visible beside the body. Match its color, shape, size and strap. Check that the bag is visible in the final full-length portrait.' :
    'If a bag or other handheld accessory is explicitly featured as an outfit piece, reproduce that exact item once. Otherwise keep both hands empty in a relaxed pose and the shoulders and back free of bags or straps. Never invent a backpack, handbag, shopping bag or other handheld prop.',
    'Match the selected pieces in color, wash, cut, length, silhouette, texture and closures. Preserve wide legs, hemlines and slits as shown. If both outerwear and an inner top are selected, layer them so both remain visible.',
    'Use plain neutral clothing only where necessary to dress the model. Do not add decorative accessories to complete the look.',
    'Head and both shoes fully in frame, realistic proportions, relaxed pose, soft studio lighting, warm neutral background. Return a single photograph without captions, borders or collage layout.'
  ].join(' ');
  const references = input.board ? [input.board, ...input.images] : input.images;
  const images = input.personPhoto ? [input.personPhoto, ...references] : references;
  return editImage(images, prompt, '1024x1536', settings, request);
}

async function editImage(images, prompt, size, settings, request = fetch) {
  if (!settings.apiKey) throw new ApiError('NOT_CONFIGURED', '请在服务端 .env 配置 OPENAI_API_KEY 并重启服务', 503);
  const form = new FormData();
  form.set('model', settings.model);
  form.set('size', size);
  form.set('quality', settings.quality);
  form.set('output_format', 'jpeg');
  form.set('n', '1');
  form.set('prompt', prompt);
  for (const [index, source] of images.entries()) {
    const [header, encoded] = source.split(',');
    const mime = header.slice(5, header.indexOf(';'));
    form.append('image[]', new Blob([Buffer.from(encoded,'base64')], {type:mime}),
      'reference-' + (index + 1) + (mime === 'image/png' ? '.png' : '.jpg'));
  }
  // Node fetch needs an explicit dispatcher for the local HTTPS proxy.
  if (process.env.HTTPS_PROXY || process.env.https_proxy || process.env.HTTP_PROXY || process.env.http_proxy) {
    proxyAgent ??= new EnvHttpProxyAgent();
  }
  const options = {
    method:'POST', headers:{Authorization:'Bearer ' + settings.apiKey}, body:form,
    dispatcher:proxyAgent, redirect:'error', signal:AbortSignal.timeout(5 * 60000)
  };
  let response;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      response = await request('https://api.openai.com/v1/images/edits', options);
      break;
    } catch (error) {
      const cause = error.cause || error;
      // Replay only connection setup failures. A reset after upload may already have started a paid edit.
      const beforeUpload = ['ECONNREFUSED','EAI_AGAIN','UND_ERR_CONNECT_TIMEOUT'].includes(cause.code) ||
        (cause.code === 'ECONNRESET' && (cause.syscall === 'connect' || /before secure TLS connection/i.test(cause.message)));
      if (!attempt && beforeUpload && !options.signal.aborted) {
        await new Promise(resolve=>setTimeout(resolve,500));
        continue;
      }
      if (error.name === 'TimeoutError' || ['UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT'].includes(cause.code))
        throw new ApiError('IMAGE_TIMEOUT','等待图像服务响应超时，请稍后重试',504);
      if (cause.code === 'ECONNRESET' || cause.code === 'UND_ERR_SOCKET')
        throw new ApiError('IMAGE_CONNECTION_RESET','与图像服务的连接中断，请稍后重试',502);
      throw new ApiError('IMAGE_SERVICE_UNAVAILABLE','无法连接图像服务，请检查后端网络及代理后重试',502);
    }
  }
  const result = await response.json().catch(()=>null);
  if (!response.ok) {
    const code = result?.error?.code;
    if (code === 'insufficient_quota' || code === 'billing_hard_limit_reached' || response.status === 402)
      throw new ApiError('IMAGE_QUOTA', 'OpenAI API 额度不足或已达到支出上限', 503);
    if ([401,403].includes(response.status) || code === 'model_not_found')
      throw new ApiError('IMAGE_ACCESS', '请检查服务端 OpenAI 密钥和图像模型访问权限', 503);
    if (response.status === 429) throw new ApiError('IMAGE_RATE_LIMIT', 'OpenAI 图像服务繁忙，请稍后重试', 429);
    if (response.status === 400 || response.status === 422) throw new ApiError('IMAGE_REJECTED', 'OpenAI 未接受这次生成请求，请检查模型配置或更换参考图', 422);
    throw new ApiError('IMAGE_SERVICE_UNAVAILABLE', 'OpenAI 图像服务暂时不可用', 502);
  }
  try { return image('data:image/jpeg;base64,' + result.data[0].b64_json); }
  catch { throw new ApiError('IMAGE_OUTPUT', 'OpenAI 未返回有效图片', 502); }
}

module.exports = { generateTryOn, editImage };
