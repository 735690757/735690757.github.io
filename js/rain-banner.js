/**
 * WebGL2 Rain Drop Banner — self-contained module
 * Usage: initRainBanner('canvas-id', { backgroundUrl: '...' })
 */
window.initRainBanner = function (canvasId, opts) {
  opts = opts || {};
  var canvas = document.getElementById(canvasId);
  if (!canvas) return;

  // Sample the decoded photo, before the rain shader changes its colours.
  const container = document.getElementById('container');
  const coverHues = new Map();
  function sampleHue(image) {
    const sample = document.createElement('canvas');
    const size = 40;
    sample.width = sample.height = size;
    const ctx = sample.getContext('2d');
    ctx.drawImage(image, 0, 0, size, size);
    const pixels = ctx.getImageData(0, 0, size, size).data;
    const photo = new Float32Array(24);
    const subject = new Float32Array(24);
    function vote(bins, hue, weight) {
      bins[hue] += weight;
      bins[(hue + 23) % 24] += weight * .5;
      bins[(hue + 1) % 24] += weight * .5;
    }
    const linear = Array.from({ length: 256 }, (_, n) =>
      n <= 10 ? n / 3294.6 : ((n / 255 + .055) / 1.055) ** 2.4);

    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 128) continue;
      const r = linear[pixels[i]], g = linear[pixels[i + 1]], b = linear[pixels[i + 2]];
      // Linear sRGB to the two chromatic axes of OKLab.
      const l = Math.cbrt(.412222 * r + .536333 * g + .051446 * b);
      const m = Math.cbrt(.211904 * r + .680700 * g + .107397 * b);
      const s = Math.cbrt(.088302 * r + .281719 * g + .629979 * b);
      const x = 1.977998 * l - 2.428592 * m + .450594 * s;
      const y = .025904 * l + .782772 * m - .808676 * s;
      const chroma = Math.hypot(x, y);
      if (chroma < .025 || m < .2 || m > .97) continue;
      // Prefer the central subject over a broad sky or background. Cap
      // chroma here so a pastel subject can compete with saturated pixels.
      const hue = Math.round(Math.atan2(y, x) * 12 / Math.PI + 24) % 24;
      const dx = (i / 4) % size + .5 - size / 2;
      const dy = Math.floor(i / (4 * size)) + .5 - size / 2;
      if (dx * dx + dy * dy <= (size / 4) ** 2) vote(subject, hue, Math.min(chroma, .055));
      vote(photo, hue, Math.min(chroma, .12));
    }
    const bins = Math.max(...subject) >= 2 ? subject : photo;
    const peak = Math.max(...bins);
    if (peak < 2) return null;
    const hue = bins.indexOf(peak) * 15;
    // Bias landscape greens towards mint and deep blues towards ice blue.
    if (hue >= 120 && hue <= 165) return (hue + 180) / 2;
    if (hue >= 225 && hue <= 270) return (hue + 220) / 2;
    return hue;
  }

  function updateCoverTheme(url, image) {
    const isPost = container.querySelector('#main > .article.wrap');
    if (image && !coverHues.has(url)) {
      try {
        coverHues.set(url, sampleHue(image));
      } catch {
        // A blocked canvas read must never interrupt the banner or navigation.
        coverHues.set(url, null);
      }
    }
    const hue = isPost && coverHues.get(url);
    container.classList.toggle('cover-themed', hue != null);
    if (hue == null) container.style.removeProperty('--cover-hue');
    else container.style.setProperty('--cover-hue', hue);
  }

  var vsSource = '#version 300 es\n' +
    'in vec4 aPosition;\n' +
    'out vec2 vUv;\n' +
    'void main() {\n' +
    '    vUv = aPosition.xy * 0.5 + 0.5;\n' +
    '    gl_Position = aPosition;\n' +
    '}';

  var fsSource = '#version 300 es\n' +
    'precision highp float;\n' +
    'out vec4 fragColor;\n' +
    'uniform vec3 iResolution;\n' +
    'uniform float iTime;\n' +
    'uniform vec4 iMouse;\n' +
    'uniform sampler2D iChannel0;\n' +
    'uniform sampler2D iChannel1;\n' +
    'uniform float u_crossfade;\n' +
    'uniform float u_rainReveal;\n' +
    'uniform vec2 u_bgScale;\n' +
    '#define S(a, b, t) smoothstep(a, b, t)\n' +
    'vec3 N13(float p) {\n' +
    '   vec3 p3 = fract(vec3(p) * vec3(.1031,.11369,.13787));\n' +
    '   p3 += dot(p3, p3.yzx + 19.19);\n' +
    '   return fract(vec3((p3.x + p3.y)*p3.z, (p3.x+p3.z)*p3.y, (p3.y+p3.z)*p3.x));\n' +
    '}\n' +
    'float N(float t) { return fract(sin(t*12345.564)*7658.76); }\n' +
    'float Saw(float b, float t) { return S(0., b, t)*S(1., b, t); }\n' +
    'vec2 DropLayer2(vec2 uv, float t) {\n' +
    '    vec2 UV = uv;\n' +
    '    uv.y += t*0.75;\n' +
    '    vec2 a = vec2(6., 1.);\n' +
    '    vec2 grid = a*2.;\n' +
    '    vec2 id = floor(uv*grid);\n' +
    '    float colShift = N(id.x);\n' +
    '    uv.y += colShift;\n' +
    '    id = floor(uv*grid);\n' +
    '    vec3 n = N13(id.x*35.2+id.y*2376.1);\n' +
    '    vec2 st = fract(uv*grid)-vec2(.5, 0.0);\n' +
    '    float x = n.x-.5;\n' +
    '    float y = UV.y*20.;\n' +
    '    float wiggle = sin(y+sin(y));\n' +
    '    x += wiggle*(.5-abs(x))*(n.z-.5);\n' +
    '    x *= .7;\n' +
    '    float ti = fract(t+n.z);\n' +
    '    y = (Saw(.85, ti)-.5)*.9+.5;\n' +
    '    vec2 p = vec2(x, y);\n' +
    '    float d = length((st-p)*a.yx);\n' +
    '    float mainDrop = S(.4, .0, d);\n' +
    '    float r = sqrt(S(1., y, st.y));\n' +
    '    float cd = abs(st.x-x);\n' +
    '    float trail = S(.23*r, .15*r*r, cd);\n' +
    '    float trailFront = S(-.02, .02, st.y-y);\n' +
    '    trail *= trailFront*r*r;\n' +
    '    y = UV.y;\n' +
    '    float trail2 = S(.2*r, .0, cd);\n' +
    '    float droplets = max(0., (sin(y*(1.-y)*120.)-st.y))*trail2*trailFront*n.z;\n' +
    '    y = fract(y*10.)+(st.y-.5);\n' +
    '    float dd = length(st-vec2(x, y));\n' +
    '    droplets = S(.3, 0., dd);\n' +
    '    float m = mainDrop+droplets*r*trailFront;\n' +
    '    return vec2(m, trail);\n' +
    '}\n' +
    'float StaticDrops(vec2 uv, float t) {\n' +
    '    uv *= 40.;\n' +
    '    vec2 id = floor(uv);\n' +
    '    uv = fract(uv)-.5;\n' +
    '    vec3 n = N13(id.x*107.45+id.y*3543.654);\n' +
    '    vec2 p = (n.xy-.5)*.7;\n' +
    '    float d = length(uv-p);\n' +
    '    float fade = Saw(.025, fract(t+n.z));\n' +
    '    float c = S(.3, 0., d)*fract(n.z*10.)*fade;\n' +
    '    return c;\n' +
    '}\n' +
    'vec2 Drops(vec2 uv, float t, float l0, float l1, float l2) {\n' +
    '    float s = StaticDrops(uv, t)*l0;\n' +
    '    vec2 m1 = DropLayer2(uv, t)*l1;\n' +
    '    vec2 m2 = DropLayer2(uv*1.85, t)*l2;\n' +
    '    float c = s+m1.x+m2.x;\n' +
    '    c = S(.3, 1., c);\n' +
    '    return vec2(c, max(m1.y*l0, m2.y*l1));\n' +
    '}\n' +
    'void main() {\n' +
    '    vec2 fragCoord = gl_FragCoord.xy;\n' +
    '    vec2 uv = (fragCoord.xy-.5*iResolution.xy) / iResolution.y;\n' +
    '    vec2 UV = fragCoord.xy/iResolution.xy;\n' +
    '    vec3 M = iMouse.xyz/iResolution.xyz;\n' +
    '    float T = iTime + M.x*2.0;\n' +
    '    float t = T * 0.2;\n' +
    '    float zoom = -cos(T*.2);\n' +
    '    uv *= .7+zoom*.3;\n' +
    '    float rainAmount = iMouse.z>0. ? M.y : sin(T*.05)*.3+.7;\n' +
    '    float maxBlur = mix(3., 6., rainAmount);\n' +
    '    float minBlur = 2.;\n' +
    '    float reveal = smoothstep(0., 1., u_rainReveal);\n' +
    '    UV = (UV-.5)*mix(1./1.05, .9+zoom*.1, reveal)+.5;\n' +
    '    float staticDrops = S(-.5, 1., rainAmount)*2.;\n' +
    '    float layer1 = S(.25, .75, rainAmount);\n' +
    '    float layer2 = S(.0, .5, rainAmount);\n' +
    '    vec2 c = Drops(uv, t, staticDrops, layer1, layer2);\n' +
    '    vec2 e = vec2(.001, 0.);\n' +
    '    float cx = Drops(uv+e, t, staticDrops, layer1, layer2).x;\n' +
    '    float cy = Drops(uv+e.yx, t, staticDrops, layer1, layer2).x;\n' +
    '    vec2 n = vec2(cx-c.x, cy-c.x) * reveal;\n' +
    '    float focus = mix(maxBlur-c.y, minBlur, S(.1, .2, c.x)) * reveal;\n' +
    '    vec2 bgUV = UV * u_bgScale + (1.0 - u_bgScale) * 0.5;\n' +
    '    vec3 col = textureLod(iChannel0, bgUV+n, focus).rgb;\n' +
    '    float pt = (T+3.)*.5;\n' +
    '    float colFade = (sin(pt*.2)*.5+.5) * reveal;\n' +
    '    col *= mix(vec3(1.), vec3(.8, .9, 1.3), colFade);\n' +
    '    float vignette = 1.-dot(UV-.5, UV-.5) * reveal;\n' +
    '    col *= vignette;\n' +
    '    vec3 col2 = textureLod(iChannel1, bgUV+n, focus).rgb;\n' +
    '    col2 *= mix(vec3(1.), vec3(.8, .9, 1.3), colFade) * vignette;\n' +
    '    col = mix(col, col2, u_crossfade);\n' +
    '    fragColor = vec4(col, 1.0);\n' +
    '}';

  // --- WebGL2 Setup ---
  var gl = canvas.getContext('webgl2', { alpha: false, antialias: false });
  if (!gl) {
    let latest;
    canvas.style.backgroundSize = 'cover';
    canvas.style.backgroundPosition = 'center';
    window.updateRainBannerBg = function (url) {
      latest = url;
      canvas.style.backgroundImage = 'url(' + JSON.stringify(url) + ')';
      updateCoverTheme(url);
      if (coverHues.has(url) || !container.querySelector('#main > .article.wrap')) return;
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => {
        if (url === latest) updateCoverTheme(url, image);
      };
      image.src = url;
    };
    window.updateRainBannerBg(opts.backgroundUrl);
    return;
  }

  function compileShader(gl, type, source) {
    var shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('RainBanner shader error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  var vertexShader = compileShader(gl, gl.VERTEX_SHADER, vsSource);
  var fragmentShader = compileShader(gl, gl.FRAGMENT_SHADER, fsSource);
  if (!vertexShader || !fragmentShader) return;

  var program = gl.createProgram();
  gl.attachShader(program, vertexShader);
  gl.attachShader(program, fragmentShader);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.error('RainBanner link error:', gl.getProgramInfoLog(program));
    return;
  }

  var positionBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
    -1.0, -1.0, 1.0, -1.0, -1.0, 1.0,
    -1.0, 1.0, 1.0, -1.0, 1.0, 1.0
  ]), gl.STATIC_DRAW);

  var posLoc = gl.getAttribLocation(program, 'aPosition');
  gl.enableVertexAttribArray(posLoc);
  gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

  var locResolution = gl.getUniformLocation(program, 'iResolution');
  var locTime = gl.getUniformLocation(program, 'iTime');
  var locMouse = gl.getUniformLocation(program, 'iMouse');
  var locChannel0 = gl.getUniformLocation(program, 'iChannel0');
  var locChannel1 = gl.getUniformLocation(program, 'iChannel1');
  var locCrossfade = gl.getUniformLocation(program, 'u_crossfade');
  var locRainReveal = gl.getUniformLocation(program, 'u_rainReveal');
  var locBgScale = gl.getUniformLocation(program, 'u_bgScale');

  function createTexture() {
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    return tex;
  }

  var texture0 = createTexture();
  var texture1 = createTexture();

  function createDefaultTexture() {
    var c = document.createElement('canvas');
    c.width = 1024; c.height = 1024;
    var ctx = c.getContext('2d');
    var grd = ctx.createLinearGradient(0, 0, 1024, 1024);
    grd.addColorStop(0, '#1a0b2e');
    grd.addColorStop(0.5, '#3a1a4e');
    grd.addColorStop(1, '#1a2a3e');
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.filter = 'blur(70px)';
    ctx.globalCompositeOperation = 'screen';
    for (var i = 0; i < 8; i++) {
      ctx.beginPath();
      var x = Math.random() * 1024;
      var y = Math.random() * 1024;
      var r = Math.random() * 200 + 150;
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = 'hsla(' + (Math.random() * 60 + 240) + ', 60%, 50%, 0.45)';
      ctx.fill();
    }
    ctx.filter = 'none';
    ctx.globalCompositeOperation = 'overlay';
    var imgData = ctx.getImageData(0, 0, 1024, 1024);
    var data = imgData.data;
    for (var i = 0; i < data.length; i += 4) {
      var noise = (Math.random() - 0.5) * 35;
      data[i] += noise;
      data[i + 1] += noise;
      data[i + 2] += noise;
    }
    ctx.putImageData(imgData, 0, 0);
    return c;
  }

  function updateTexture(tex, source) {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  var placeholder = createDefaultTexture();
  updateTexture(texture0, placeholder);
  updateTexture(texture1, placeholder);

  var currentBgUrl = null;
  var pendingTexture = null;
  var backgrounds = [null, null];
  var activeTex = 0;
  var crossfade = 0.0;
  var crossfadeTarget = 0.0;
  var crossfadeSpeed = 0.015;
  var bgScale = [1.0, 1.0];
  var bgImageW = 1024, bgImageH = 1024;
  var revealStart = -Infinity;
  var expandingCover = null;
  canvas.addEventListener('cover-reveal', function (event) {
    expandingCover = null;
    // Catch up to the zoom timeline if the article took longer to load.
    revealStart = event.detail.rainStart;
    // Scrolling back to the header can precede the visibility observer by a frame.
    if (frameId === null) draw(performance.now());
  });

  function updateBgScale() {
    var scaleX = canvas.width / bgImageW;
    var scaleY = canvas.height / bgImageH;
    var cover = Math.max(scaleX, scaleY);
    bgScale[0] = Math.max(scaleX / cover, 0.001);
    bgScale[1] = Math.max(scaleY / cover, 0.001);
  }

  function showTexture(index, transitioning) {
    activeTex = index;
    crossfade = transitioning ? 1.0 : 0.0;
    crossfadeTarget = 1.0;
    bgImageW = backgrounds[index].width;
    bgImageH = backgrounds[index].height;
    updateBgScale();
  }

  function loadBgTexture(url) {
    if (!url) return;
    url = new URL(url, document.baseURI).href;
    updateCoverTheme(url);
    if (url === currentBgUrl) return pendingTexture;
    currentBgUrl = url;
    pendingTexture = null;
    var transition = document.querySelector('.cover-transition');
    expandingCover = transition && !transition.classList.contains('returning') ? transition : null;
    var transitioning = !!transition;
    revealStart = -Infinity;
    // The previous page is often still in WebGL's other crossfade texture.
    if (backgrounds[activeTex] && backgrounds[activeTex].url === url) return;
    var next = 1 - activeTex;
    if (backgrounds[next] && backgrounds[next].url === url) {
      showTexture(next, transitioning);
      return;
    }

    var img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.src = url;
    pendingTexture = img.decode().then(function () {
      if (url !== currentBgUrl) return;
      updateTexture(next === 0 ? texture0 : texture1, img);
      backgrounds[next] = { url: url, width: img.naturalWidth, height: img.naturalHeight };
      showTexture(next, transitioning);
      updateCoverTheme(url, img);
    }).catch(function () {
      if (url === currentBgUrl) currentBgUrl = null;
    });
    return pendingTexture;
  }

  window.updateRainBannerBg = loadBgTexture;

  if (opts.backgroundUrl) {
    loadBgTexture(opts.backgroundUrl);
  }

  // --- Resize ---
  function resize() {
    var dpr = window.devicePixelRatio || 1;
    var rect = canvas.getBoundingClientRect();
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    gl.viewport(0, 0, canvas.width, canvas.height);
    updateBgScale();
  }
  window.addEventListener('resize', resize);
  resize();

  // --- Mouse ---
  var mouse = { x: 0, y: 0, z: 0, w: 0 };
  canvas.addEventListener('mousedown', function (e) {
    mouse.z = 1;
    mouse.x = e.clientX * (window.devicePixelRatio || 1);
    mouse.y = canvas.height - (e.clientY * (window.devicePixelRatio || 1));
  });
  window.addEventListener('mouseup', function () { mouse.z = 0; });
  window.addEventListener('mousemove', function (e) {
    if (mouse.z > 0) {
      mouse.x = e.clientX * (window.devicePixelRatio || 1);
      mouse.y = canvas.height - (e.clientY * (window.devicePixelRatio || 1));
    }
  });

  // --- Render Loop ---
  var startTime = performance.now();
  var frameId = requestAnimationFrame(render);
  if ('IntersectionObserver' in window) {
    var visibility = new IntersectionObserver(function (entries) {
      var visible = entries[entries.length - 1].isIntersecting;
      if (visible && frameId === null) {
        frameId = requestAnimationFrame(render);
      } else if (!visible) {
        cancelAnimationFrame(frameId);
        frameId = null;
      }
    }, { rootMargin: '160px 0px 0px' });
    visibility.observe(canvas.parentElement);
  }

  function render(time) {
    frameId = requestAnimationFrame(render);
    if (expandingCover && expandingCover.isConnected) return;
    draw(time);
  }

  function draw(time) {
    // Animate crossfade
    if (crossfade < crossfadeTarget) {
      crossfade = Math.min(crossfade + crossfadeSpeed, crossfadeTarget);
    } else if (crossfade > crossfadeTarget) {
      crossfade = Math.max(crossfade - crossfadeSpeed, crossfadeTarget);
    }

    gl.useProgram(program);
    var t = (time - startTime) * 0.001;
    gl.uniform1f(locTime, t);
    gl.uniform3f(locResolution, canvas.width, canvas.height, 1.0);
    gl.uniform4f(locMouse, mouse.x, mouse.y, mouse.z, mouse.w);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture0);
    gl.uniform1i(locChannel0, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, texture1);
    gl.uniform1i(locChannel1, 1);

    gl.uniform1f(locCrossfade, activeTex === 1 ? crossfade : (1.0 - crossfade));
    gl.uniform1f(locRainReveal, Math.max(0, Math.min(1, (time - revealStart) / 670)));
    gl.uniform2f(locBgScale, bgScale[0], bgScale[1]);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }
};
