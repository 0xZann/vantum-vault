/* Vantum 3D — hero logo + lattice, vault door, $VANTUM coin. Plain WebGL2, no dependencies.
   Falls back to the existing 2D/CSS visuals when WebGL2 is unavailable. */
(function () {
  'use strict';
  var reduce = false;
  try { reduce = matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) {}
  var T0 = performance.now();

  // ---------- math ----------
  var M = {
    id: function () { return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]; },
    mul: function (a, b) { var o = new Array(16); for (var i = 0; i < 4; i++) for (var j = 0; j < 4; j++) { var s = 0; for (var k = 0; k < 4; k++) s += a[k*4+j] * b[i*4+k]; o[i*4+j] = s; } return o; },
    T: function (x, y, z) { return [1,0,0,0, 0,1,0,0, 0,0,1,0, x,y,z,1]; },
    S: function (s) { return [s,0,0,0, 0,s,0,0, 0,0,s,0, 0,0,0,1]; },
    RX: function (a) { var c = Math.cos(a), s = Math.sin(a); return [1,0,0,0, 0,c,s,0, 0,-s,c,0, 0,0,0,1]; },
    RY: function (a) { var c = Math.cos(a), s = Math.sin(a); return [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,0,1]; },
    RZ: function (a) { var c = Math.cos(a), s = Math.sin(a); return [c,s,0,0, -s,c,0,0, 0,0,1,0, 0,0,0,1]; },
    persp: function (fov, asp, n, f) { var t = 1 / Math.tan(fov / 2); return [t/asp,0,0,0, 0,t,0,0, 0,0,(f+n)/(n-f),-1, 0,0,2*f*n/(n-f),0]; },
    look: function (e, c) {
      var z = [e[0]-c[0], e[1]-c[1], e[2]-c[2]], l = Math.hypot(z[0], z[1], z[2]); z = [z[0]/l, z[1]/l, z[2]/l];
      var x = [z[2], 0, -z[0]]; l = Math.hypot(x[0], x[1], x[2]) || 1; x = [x[0]/l, 0, x[2]/l];
      var y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
      return [x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0,
        -(x[0]*e[0]+x[1]*e[1]+x[2]*e[2]), -(y[0]*e[0]+y[1]*e[1]+y[2]*e[2]), -(z[0]*e[0]+z[1]*e[1]+z[2]*e[2]), 1];
    },
    chain: function () { var r = arguments[0]; for (var i = 1; i < arguments.length; i++) r = M.mul(r, arguments[i]); return r; }
  };
  var cl = function (v, a, b) { return Math.max(a === undefined ? 0 : a, Math.min(b === undefined ? 1 : b, v)); };
  var seg = function (t, a, b) { return cl((t - a) / (b - a)); };
  var eo = function (p) { return 1 - Math.pow(1 - p, 3); };
  var eio = function (p) { return p < .5 ? 4*p*p*p : 1 - Math.pow(-2*p + 2, 3) / 2; };
  var eback = function (p) { var c1 = 1.4, c3 = c1 + 1; return 1 + c3*Math.pow(p-1, 3) + c1*Math.pow(p-1, 2); };
  var hash = function (n) { n = Math.sin(n * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };
  var lerp = function (a, b, k) { return a + (b - a) * k; };

  var VS_LIT = '#version 300 es\nlayout(location=0) in vec3 aP;layout(location=1) in vec3 aN;uniform mat4 uModel,uVP;out vec3 vP;out vec3 vN;' +
    'void main(){vec4 w=uModel*vec4(aP,1.);vP=w.xyz;vN=mat3(uModel)*aN;gl_Position=uVP*w;}';
  var FS_LIT = '#version 300 es\nprecision highp float;in vec3 vP;in vec3 vN;' +
    'uniform vec3 uCam,uColor,uEmisC;uniform float uMetal,uRough,uEnvRot,uEmis,uSweep;out vec4 o;' +
    'vec3 lin(vec3 c){return pow(c,vec3(2.2));}' +
    'vec3 env(vec3 r,float ro){float w=.02+ro*.35;vec3 c=mix(vec3(.004,.004,.005),vec3(.03,.034,.045),smoothstep(-.3,.7,r.y));' +
    'c+=vec3(1.,.97,.92)*smoothstep(.82-w,.9,r.y)*1.25;float a=atan(r.z,r.x)+uEnvRot;' +
    'c+=vec3(1.,.96,.9)*smoothstep(.97-w,1.,cos(a))*smoothstep(-.4,.1,r.y)*2.4;' +
    'c+=vec3(.05,.25,1.)*smoothstep(.975-w,1.,cos(a-2.3))*smoothstep(-.6,.3,r.y)*1.1;' +
    'c+=vec3(.9,.9,1.)*smoothstep(.993-w*.5,1.,cos(a+1.9))*.9;' +
    'c+=vec3(1.)*smoothstep(.06+w,0.,abs(r.x-uSweep))*smoothstep(-.2,.5,r.y)*2.5;return c;}' +
    'void main(){vec3 N=normalize(vN);vec3 V=normalize(uCam-vP);if(dot(N,V)<0.)N=-N;vec3 base=lin(uColor);float m=uMetal,ro=uRough;' +
    'vec3 F0=mix(vec3(.04),base,m);float NV=max(dot(N,V),0.);vec3 F=F0+(1.-F0)*pow(1.-NV,5.)*(1.-ro*.7);' +
    'vec3 spec=env(reflect(-V,N),ro)*F;vec3 L=normalize(vec3(-.5,.9,.7));vec3 H=normalize(L+V);' +
    'float sp=pow(max(dot(N,H),0.),mix(400.,20.,ro))*(1.-ro)*2.;vec3 diff=base*(1.-m)*(.06+.55*max(dot(N,L),0.)+.12*max(N.y,0.));' +
    'vec3 c=diff+spec+sp*mix(vec3(1.),base,m)+uEmisC*uEmis;c=(c*(2.51*c+.03))/(c*(2.43*c+.59)+.14);' +
    'o=vec4(pow(clamp(c,0.,1.),vec3(1./2.2)),1.);}';
  var VS_PTS = '#version 300 es\nlayout(location=0) in vec3 aP;layout(location=1) in vec4 aC;uniform mat4 uModel,uVP;uniform float uSize,uCollapse,uTime;out vec4 vC;' +
    'void main(){float id=float(gl_VertexID);vec3 p=aP*(1.-uCollapse)+uCollapse*.04*vec3(sin(uTime*3.+id),cos(uTime*2.+id),sin(id));' +
    'gl_Position=uVP*uModel*vec4(p,1.);gl_PointSize=uSize*aC.a/gl_Position.w;vC=aC;}';
  var FS_PTS = '#version 300 es\nprecision highp float;in vec4 vC;uniform float uAlpha;out vec4 o;' +
    'void main(){vec2 q=gl_PointCoord*2.-1.;float d=dot(q,q);if(d>1.)discard;float core=smoothstep(.35,.0,d);float glow=pow(1.-d,2.5);' +
    'float a=(glow*.5+core)*uAlpha;o=vec4(vC.rgb*(glow*.55+core*1.2)*uAlpha,a);}';
  var VS_LN = '#version 300 es\nlayout(location=0) in vec3 aP;uniform mat4 uModel,uVP;uniform float uCollapse;void main(){gl_Position=uVP*uModel*vec4(aP*(1.-uCollapse),1.);}';
  var FS_LN = '#version 300 es\nprecision highp float;uniform vec4 uCol;out vec4 o;void main(){o=vec4(uCol.rgb*uCol.a,uCol.a);}';

  // ---------- geometry (plain arrays, uploaded per context) ----------
  function norm(v) { var l = Math.hypot.apply(null, v) || 1; return v.map(function (a) { return a / l; }); }
  function area(P) { var s = 0; for (var i = 0; i < P.length; i++) { var a = P[i], b = P[(i+1) % P.length]; s += a[0]*b[1] - b[0]*a[1]; } return s / 2; }
  function inset(P, b) { var n = P.length; return P.map(function (p, i) { var a = P[(i-1+n) % n], c = P[(i+1) % n];
    var e1 = norm([p[0]-a[0], p[1]-a[1]]), e2 = norm([c[0]-p[0], c[1]-p[1]]), n1 = [-e1[1], e1[0]], n2 = [-e2[1], e2[0]];
    var k = b / (1 + n1[0]*n2[0] + n1[1]*n2[1]); return [p[0] + (n1[0]+n2[0])*k, p[1] + (n1[1]+n2[1])*k]; }); }
  function push(D, p, n) { D.push(p[0], p[1], p[2], n[0], n[1], n[2]); }
  function tri(D, a, b, c, n) { push(D, a, n); push(D, b, n); push(D, c, n); }
  function quad(D, a, b, c, d, n) { tri(D, a, b, c, n); tri(D, a, c, d, n); }
  function extrude(P, d, b) {
    if (area(P) < 0) P = P.slice().reverse();
    var I = inset(P, b), D = [], h = d / 2, i, j, s;
    for (var si = 0; si < 2; si++) { s = si ? -1 : 1; var z = h*s, zc = (h-b)*s;
      for (i = 1; i < I.length - 1; i++) tri(D, [I[0][0], I[0][1], z], [I[i][0], I[i][1], z], [I[i+1][0], I[i+1][1], z], [0, 0, s]);
      for (i = 0; i < P.length; i++) { j = (i+1) % P.length; var e = norm([P[j][0]-P[i][0], P[j][1]-P[i][1]]);
        quad(D, [P[i][0], P[i][1], zc], [P[j][0], P[j][1], zc], [I[j][0], I[j][1], z], [I[i][0], I[i][1], z], norm([e[1], -e[0], s*1.1])); } }
    for (i = 0; i < P.length; i++) { j = (i+1) % P.length; var e2 = norm([P[j][0]-P[i][0], P[j][1]-P[i][1]]);
      quad(D, [P[i][0], P[i][1], -(h-b)], [P[j][0], P[j][1], -(h-b)], [P[j][0], P[j][1], h-b], [P[i][0], P[i][1], h-b], [e2[1], -e2[0], 0]); }
    return D;
  }
  function lathe(prof, seg) { var D = []; for (var k = 0; k < seg; k++) { var a0 = k/seg*Math.PI*2, a1 = (k+1)/seg*Math.PI*2;
    for (var i = 0; i < prof.length - 1; i++) { var r0 = prof[i][0], z0 = prof[i][1], r1 = prof[i+1][0], z1 = prof[i+1][1], nn = norm([-(z1-z0), r1-r0]);
      var P = function (r, z, a) { return [r*Math.cos(a), r*Math.sin(a), z]; }, N = function (a) { return [nn[1]*Math.cos(a), nn[1]*Math.sin(a), nn[0]]; };
      var A = P(r0, z0, a0), B = P(r0, z0, a1), C = P(r1, z1, a1), E = P(r1, z1, a0);
      push(D, A, N(a0)); push(D, B, N(a1)); push(D, C, N(a1)); push(D, A, N(a0)); push(D, C, N(a1)); push(D, E, N(a0)); } } return D; }
  function torus(R, r, su, sv) { var D = [];
    for (var i = 0; i < su; i++) for (var j = 0; j < sv; j++) { var us = [i/su*6.2832, (i+1)/su*6.2832], vs = [j/sv*6.2832, (j+1)/sv*6.2832];
      [[0,0],[1,0],[1,1],[0,0],[1,1],[0,1]].forEach(function (q) { var u = us[q[0]], v = vs[q[1]];
        push(D, [(R + r*Math.cos(v))*Math.cos(u), (R + r*Math.cos(v))*Math.sin(u), r*Math.sin(v)], [Math.cos(v)*Math.cos(u), Math.cos(v)*Math.sin(u), Math.sin(v)]); }); }
    return D; }

  var toW = function (p) { return [(p[0]-70)/32, (70-p[1])/32]; };
  var LP = [[38,38],[54,38],[76,102],[64,102]].map(toW), RP = [[86,38],[102,38],[87.6,80],[71.6,80]].map(toW);
  var GEO = {};
  function geo(name) { if (GEO[name]) return GEO[name]; var d;
    if (name === 'L') d = extrude(LP, .42, .05); else if (name === 'R') d = extrude(RP, .42, .05);
    else if (name === 'Lt') d = extrude(LP, .14, .03); else if (name === 'Rt') d = extrude(RP, .14, .03);
    else if (name === 'coin') { var R = 1.5, h = .16, b = .06; d = lathe([[0,h],[R-.32,h],[R-.28,h-.03],[R-.2,h-.03],[R-.16,h],[R-b,h],[R,h-b],[R,-h+b],[R-b,-h],[R-.16,-h],[R-.2,-h+.03],[R-.28,-h+.03],[R-.32,-h],[0,-h]], 96); }
    else if (name === 'ringA') d = torus(1.7, .11, 80, 16); else if (name === 'ringB') d = torus(1.3, .05, 80, 12);
    else if (name === 'ringC') d = torus(2.15, .045, 80, 10); else if (name === 'ringD') d = torus(1.02, .03, 64, 8);
    else if (name === 'notch') d = extrude([[-.07,-.18],[.07,-.18],[.07,.18],[-.07,.18]], .14, .025);
    else if (name === 'hub') d = lathe([[0,.22],[.85,.22],[.95,.12],[.95,-.12],[.85,-.22],[0,-.22]], 80);
    return (GEO[name] = d); }
  var LAT = (function () { var pts = [], ln = [], lat = [];
    for (var i = 0; i < 6; i++) for (var j = 0; j < 6; j++) for (var k = 0; k < 6; k++) { var n = i*36 + j*6 + k; lat.push([i-2.5 + (hash(n+1)-.5)*.35, j-2.5 + (hash(n+2)-.5)*.35, k-2.5 + (hash(n+3)-.5)*.35]); }
    lat.forEach(function (p, n) { var b = hash(n + 9) > .88; pts.push(p[0], p[1], p[2], b ? .05 : .95, b ? .35 : .93, b ? 1 : .88, b ? 2.6 : 1.3); });
    lat.forEach(function (p, n) { var i = Math.floor(n/36), j = Math.floor(n/6) % 6, k = n % 6;
      if (k < 5) ln.push.apply(ln, p.concat(lat[n+1])); if (j < 5) ln.push.apply(ln, p.concat(lat[n+6])); if (i < 5) ln.push.apply(ln, p.concat(lat[n+36])); });
    return { pts: pts, ln: ln }; })();

  var CR = [.913,.898,.851], BL = [0,.32,1], GUN = [.24,.25,.28];
  var MAT = { cream: { color: CR, metal: .2, rough: .3, emis: .22, emisC: [.82,.78,.66] },
    blue: { color: BL, metal: .75, rough: .14, emis: .15, emisC: [0,.12,.6] },
    gold: { color: CR, metal: .6, rough: .25 }, gun: { color: [.15,.16,.18], metal: 1, rough: .3 },
    glow: { color: BL, metal: .7, rough: .15, emis: .6, emisC: [0,.25,1] }, coin: { color: GUN, metal: 1, rough: .22 } };

  // ---------- engine per canvas ----------
  function Engine(canvas) {
    var gl = canvas.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) return null;
    function prog(vs, fs) { var p = gl.createProgram();
      [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (x) { var sh = gl.createShader(x[0]); gl.shaderSource(sh, x[1]); gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); gl.attachShader(p, sh); });
      gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error('link');
      var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (var i = 0; i < n; i++) { var a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
      return { p: p, u: u }; }
    var LIT = prog(VS_LIT, FS_LIT), PTS = prog(VS_PTS, FS_PTS), LNS = prog(VS_LN, FS_LN);
    var cache = {};
    function mesh(name) { if (cache[name]) return cache[name]; var d = geo(name); var vao = gl.createVertexArray(); gl.bindVertexArray(vao);
      var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(d), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 24, 0); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 12);
      return (cache[name] = { vao: vao, count: d.length / 6 }); }
    function buf(arr, stride, sizes) { var vao = gl.createVertexArray(); gl.bindVertexArray(vao); var b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(arr), gl.STATIC_DRAW); var off = 0;
      sizes.forEach(function (s, i) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, s, gl.FLOAT, false, stride, off); off += s * 4; });
      return { vao: vao, count: arr.length / (stride / 4) }; }
    var latP = null, latL = null;
    var E = { gl: gl, canvas: canvas, w: 1, h: 1,
      resize: function () { var dpr = Math.min(window.devicePixelRatio || 1, 1.75), w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
        if (w !== canvas.width || h !== canvas.height) { canvas.width = w; canvas.height = h; } E.w = w; E.h = h; },
      render: function (sc) {
        E.resize(); gl.viewport(0, 0, E.w, E.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND);
        var c = sc.cam, VP = M.mul(M.persp(c.fov * Math.PI / 180, E.w / E.h, .1, 100), M.look(c.eye, c.tgt));
        gl.useProgram(LIT.p); var u = LIT.u;
        gl.uniformMatrix4fv(u.uVP, false, VP); gl.uniform3fv(u.uCam, c.eye); gl.uniform1f(u.uEnvRot, sc.envRot || 0); gl.uniform1f(u.uSweep, sc.sweep === undefined ? 9 : sc.sweep);
        (sc.objs || []).forEach(function (o) { var m = mesh(o.mesh); gl.uniformMatrix4fv(u.uModel, false, o.M); gl.uniform3fv(u.uColor, o.color); gl.uniform1f(u.uMetal, o.metal);
          gl.uniform1f(u.uRough, o.rough); gl.uniform1f(u.uEmis, o.emis || 0); gl.uniform3fv(u.uEmisC, o.emisC || [0,0,0]); gl.bindVertexArray(m.vao); gl.drawArrays(gl.TRIANGLES, 0, m.count); });
        if (sc.lattice) { var L = sc.lattice; if (!latP) { latP = buf(LAT.pts, 28, [3, 4]); latL = buf(LAT.ln, 12, [3]); }
          gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.ONE, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
          gl.useProgram(LNS.p); gl.uniformMatrix4fv(LNS.u.uVP, false, VP); gl.uniformMatrix4fv(LNS.u.uModel, false, L.M); gl.uniform1f(LNS.u.uCollapse, L.collapse || 0);
          gl.uniform4fv(LNS.u.uCol, [.85, .85, .8, .09 * L.alpha]); gl.bindVertexArray(latL.vao); gl.drawArrays(gl.LINES, 0, latL.count);
          gl.useProgram(PTS.p); gl.uniformMatrix4fv(PTS.u.uVP, false, VP); gl.uniformMatrix4fv(PTS.u.uModel, false, L.M); gl.uniform1f(PTS.u.uSize, L.size * E.h / 1080);
          gl.uniform1f(PTS.u.uCollapse, L.collapse || 0); gl.uniform1f(PTS.u.uTime, sc.t); gl.uniform1f(PTS.u.uAlpha, L.alpha); gl.bindVertexArray(latP.vao); gl.drawArrays(gl.POINTS, 0, latP.count);
          gl.depthMask(true); gl.disable(gl.BLEND); }
      } };
    return E;
  }

  function logoObjs(B, pL, pR, thin, glow) {
    var o = [], l = thin ? 'Lt' : 'L', r = thin ? 'Rt' : 'R';
    if (pL > 0) { var q = eo(pL); o.push(Object.assign({ mesh: l, M: M.chain(B, M.T(0, -(1-q)*2.4, (1-q)*.6), M.RY((1-q)*.9)) }, MAT.cream)); }
    if (pR > 0) { var q2 = eback(pR); var m = Object.assign({}, MAT.blue); if (glow) { m.emis = .15 + glow * .45; m.emisC = [0, .1, .85]; }
      o.push(Object.assign({ mesh: r, M: M.chain(B, M.T((1-q2)*1.6, (1-q2)*2.2, -(1-q2)), M.RZ((1-q2)*1.3)) }, m)); }
    return o;
  }

  // ---------- pointer ----------
  function tracker(el) { var s = { x: 0, y: 0, tx: 0, ty: 0, over: false };
    window.addEventListener('pointermove', function (e) { var r = el.getBoundingClientRect();
      s.tx = cl((e.clientX - (r.left + r.width / 2)) / (r.width / 2), -1.5, 1.5); s.ty = cl((e.clientY - (r.top + r.height / 2)) / (r.height / 2), -1.5, 1.5);
      s.over = e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom; }, { passive: true });
    s.step = function (k) { s.x = lerp(s.x, s.tx, k); s.y = lerp(s.y, s.ty, k); }; return s; }

  var views = [];
  function addView(canvas, host, scene) {
    var E = null; try { E = Engine(canvas); } catch (e) { E = null; }
    if (!E) return false;
    var v = { E: E, scene: scene, visible: true, ptr: tracker(host), seen: -1 };
    try { new IntersectionObserver(function (es) { v.visible = es[0].isIntersecting; if (v.visible && v.seen < 0) v.seen = (performance.now() - T0) / 1000; }, { rootMargin: '80px' }).observe(host); } catch (e) {}
    views.push(v); return true;
  }

  // ---------- hero ----------
  var hero = document.getElementById('hero3d'), cv = document.getElementById('cv');
  var mode = { collapsed: false, k: 0 };
  window.addEventListener('vantum:mode', function (e) { mode.collapsed = !!e.detail; });
  if (hero && cv) {
    var hc = document.createElement('canvas');
    hc.setAttribute('aria-hidden', 'true');
    hc.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y';
    hero.insertBefore(hc, cv.nextSibling);
    var ok = addView(hc, hero, function (t, p, v) {
      var skip = document.documentElement.classList.contains('kskip');
      var start = reduce ? -10 : (skip ? .1 : 1.9); // after the page intro doors open (or right away when the intro is skipped)
      var lt = t - start;
      mode.k = lerp(mode.k, mode.collapsed ? 1 : 0, reduce ? 1 : .06);
      var idle = reduce ? 0 : Math.sin(t * .45) * .3;
      var B = M.chain(M.T(0, .05, 0), M.RY(-.5 * (1 - eio(seg(lt, 0, 2.4))) + idle + p.x * .55), M.RX(p.y * .3), M.S(.78 + mode.k * .08));
      var objs = logoObjs(B, seg(lt, 0, 1.1), seg(lt, .6, 1.5), false, mode.k);
      var LB = M.chain(M.RY(t * .22 + p.x * .4), M.RX(.45 + p.y * .25), M.S(.52));
      var w = hc.clientWidth || 1, h = hc.clientHeight || 1, asp = w / h;
      return { t: t, objs: objs, envRot: .4 + t * .05 + p.x * .4, sweep: -1.4 + 2.8 * eio(seg(lt, 1.6, 2.8)),
        lattice: { M: LB, alpha: seg(lt, -.4, 1.2) * (1 - mode.k * .2), size: 170, collapse: eio(mode.k) * .92 },
        cam: { eye: [0, .35, asp < .9 ? 9.4 : 7.6], tgt: [0, 0, 0], fov: 32 } };
    });
    if (ok) { cv.style.display = 'none'; window.__v3dHero = true; }
  }

  // ---------- vault door ----------
  var vh = document.querySelector('#how [aria-hidden="true"]');
  if (vh) {
    var vf = vh.firstElementChild;
    var vc = document.createElement('canvas'); vc.setAttribute('aria-hidden', 'true');
    vc.style.cssText = 'width:min(440px,90vw);height:min(440px,90vw);display:block';
    if (addView(vc, vh, function (t, p, v) {
      var since = v.seen < 0 ? 0 : t - v.seen, open = reduce ? 1 : eio(seg(since, .3, 2.2));
      var B = M.chain(M.RY(-.3 + p.x * .35 + Math.sin(t * .3) * .08), M.RX(.12 + p.y * .25), M.S(.92));
      var o = [], add = function (mesh, X, mat) { o.push(Object.assign({ mesh: mesh, M: M.chain(B, X) }, mat)); };
      var sp = reduce ? 0 : 1;
      add('ringC', M.chain(M.T(0, 0, -.1), M.RZ(t * .1 * sp)), MAT.gun); add('ringA', M.RZ(-t * .25 * sp), MAT.gold);
      add('ringB', M.chain(M.T(0, 0, .12 * open), M.RZ(t * .5 * sp)), MAT.glow); add('ringD', M.chain(M.T(0, 0, .25 * open), M.RZ(-t * .8 * sp)), MAT.gold);
      for (var i = 0; i < 24; i++) { var a = i / 24 * Math.PI * 2 + t * .18 * sp; add('notch', M.chain(M.RZ(a), M.T(0, 1.93 + (1 - open) * -.25 + open * .12, 0)), i % 6 === 0 ? MAT.glow : MAT.gun); }
      add('hub', M.chain(M.T(0, 0, .2 * open), M.RZ(-t * .3 * sp)), { color: [.15,.16,.18], metal: 1, rough: .45 });
      o = o.concat(logoObjs(M.chain(B, M.T(0, 0, .35 + .3 * open), M.S(.38)), 1, 1, true));
      return { t: t, objs: o, envRot: .4 + t * .08, sweep: -1.5 + 3 * ((t * .2) % 1), cam: { eye: [0, 0, 7.2], tgt: [0, 0, 0], fov: 34 } };
    })) { vh.insertBefore(vc, vf); vf.style.display = 'none'; }
  }

  // ---------- $VANTUM coin ----------
  var th = document.querySelector('#token h2');
  if (th) {
    var wrap = document.createElement('div'); wrap.setAttribute('aria-hidden', 'true');
    var big = document.body && document.body.getAttribute('data-page') === 'token';
    wrap.style.cssText = big ? 'flex:0 0 auto;width:clamp(220px,30vw,400px);aspect-ratio:1;margin:-40px 0 -30px;order:2' : 'flex:0 0 auto;width:clamp(150px,18vw,230px);aspect-ratio:1;margin:-30px 0 -20px;order:2';
    var cc = document.createElement('canvas'); cc.style.cssText = 'width:100%;height:100%;display:block'; wrap.appendChild(cc);
    if (th.nextElementSibling) th.nextElementSibling.style.order = '3';
    th.parentNode.insertBefore(wrap, th.nextSibling);
    var spin = 0, last = 0;
    if (!addView(cc, wrap, function (t, p, v) {
      var dt = Math.min(.05, t - last); last = t; spin += dt * (reduce ? 0 : (p.over ? 2.6 : .8));
      var since = v.seen < 0 ? 0 : t - v.seen, intro = reduce ? 0 : (1 - eo(seg(since, 0, 1.6))) * Math.PI * 4;
      var B = M.chain(M.RY(spin + intro + p.x * .3), M.RX(.15 + p.y * .2), M.S(1));
      var o = [Object.assign({ mesh: 'coin', M: B }, MAT.coin)];
      [1, -1].forEach(function (s) { o = o.concat(logoObjs(M.chain(B, s < 0 ? M.RY(Math.PI) : M.id(), M.T(0, 0, .2), M.S(.62)), 1, 1, true)); });
      return { t: t, objs: o, envRot: .4 + t * .05, sweep: -1.5 + 3 * ((t * .25) % 1), cam: { eye: [0, 0, 6.2], tgt: [0, 0, 0], fov: 32 } };
    })) wrap.remove();
  }

  // ---------- intro (page-load doors) ----------
  var ki = document.querySelector('.kintro'), kis = ki && ki.querySelector('svg.kilogo');
  if (ki && kis && !reduce && !document.documentElement.classList.contains('kskip')) {
    var ic = document.createElement('canvas'); ic.className = 'kilogo'; ic.setAttribute('aria-hidden', 'true');
    ic.style.cssText = 'width:240px;height:240px;display:block';
    if (addView(ic, ki, function (t, p, v) {
      if (t > 3.1) { v.dead = true; }
      var split = eio(seg(t, 1.8, 2.55)), turn = -.35 * (1 - eio(seg(t, 0, 1.7)));
      var B = M.chain(M.RY(turn), M.RX(.06), M.S(.82));
      var o = logoObjs(M.chain(B, M.T(-.55 * split, -.3 * split, 0)), seg(t, .15, .85), 0)
        .concat(logoObjs(M.chain(B, M.T(.55 * split, .3 * split, 0)), 0, seg(t, .55, 1.2)));
      return { t: t, objs: o, envRot: 3, sweep: -1.4 + 2.8 * eio(seg(t, .9, 1.9)), cam: { eye: [0, 0, 6.4], tgt: [0, 0, 0], fov: 30 } };
    })) { ki.replaceChild(ic, kis); }
  }

  // ---------- header logo ----------
  var hl = document.querySelector('header .klogo, header a.logo'), hs = hl && hl.querySelector('svg');
  if (hl && hs) {
    var sz = parseInt(hs.getAttribute('width'), 10) || 30; if (window.matchMedia && matchMedia('(max-width:760px)').matches) sz = Math.min(sz, 26);
    var lc = document.createElement('canvas'); lc.setAttribute('aria-hidden', 'true');
    lc.style.cssText = 'width:' + (sz + 8) + 'px;height:' + (sz + 8) + 'px;display:block;margin:-4px';
    var hspin = 0, hlast = 0;
    if (addView(lc, hl, function (t, p, v) {
      var dt = Math.min(.05, t - hlast); hlast = t; if (p.over && !reduce) hspin += dt * 5; else hspin = lerp(hspin, Math.round(hspin / (Math.PI * 2)) * Math.PI * 2, .08);
      var B = M.chain(M.RY((reduce ? -.3 : Math.sin(t * .7) * .4) + hspin), M.RX(.05), M.S(.95));
      return { t: t, objs: logoObjs(B, 1, 1), envRot: 3 + t * .05, sweep: -1.5 + 3 * ((t * .18) % 1), cam: { eye: [0, 0, 6.2], tgt: [0, 0, 0], fov: 26 } };
    })) { hl.replaceChild(lc, hs); }
  }

  // ---------- loop ----------
  function frame() {
    var t = (performance.now() - T0) / 1000;
    for (var i = 0; i < views.length; i++) { var v = views[i]; if (!v.visible || v.dead) continue; v.ptr.step(reduce ? 1 : .08);
      try { v.E.render(v.scene(t, v.ptr, v)); } catch (e) { v.visible = false; } }
    if (!reduce) requestAnimationFrame(frame);
  }
  // Draw the first frame right away so the 3D is already there when the page fades in.
  if (views.length) { if (reduce) { frame(); window.addEventListener('resize', frame); } else frame(); }
  window.__v3d = views.length;
})();
