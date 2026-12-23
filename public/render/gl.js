// The little of WebGL2 that is needed: programs, streamed and indexed meshes and off-screen targets.
export function program(gl, [vert, frag]) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {};
  for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
    const { name } = gl.getActiveUniform(p, i);
    u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
  }
  return { p, u };
}

/** A vertex array of interleaved floats, attribute i taking sizes[i] of them; indexed when `indices` is given. */
export function mesh(gl, sizes, data, indices, usage = gl.STATIC_DRAW) {
  const vao = gl.createVertexArray(), buffer = gl.createBuffer(), stride = sizes.reduce((a, b) => a + b, 0);
  gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  sizes.reduce((at, size, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * 4, at * 4); return at + size; }, 0);
  if (data) gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  if (indices) { gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, usage); }
  gl.bindVertexArray(null);
  return {
    count: indices ? indices.length : data ? data.length / stride : 0,
    fill(next, length = next.length) { gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.bufferData(gl.ARRAY_BUFFER, next, gl.DYNAMIC_DRAW, 0, length); this.count = length / stride; },
    draw(mode = gl.TRIANGLES) { gl.bindVertexArray(vao); if (indices) gl.drawElements(mode, this.count, gl.UNSIGNED_INT, 0); else gl.drawArrays(mode, 0, this.count); },
  };
}

/** An off-screen colour target; with `samples` it is multisampled, with depth, and read back through `resolve`. */
export function target(gl, w, h, samples = 0) {
  const fbo = gl.createFramebuffer(), tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const buffers = [];
  let multi = null;
  if (samples) {
    multi = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, multi);
    for (const [format, attach] of [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) {
      const rb = gl.createRenderbuffer(); buffers.push(rb);
      gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, attach, gl.RENDERBUFFER, rb);
    }
  }
  return {
    w, h, tex,
    bind() { gl.bindFramebuffer(gl.FRAMEBUFFER, multi || fbo); gl.viewport(0, 0, w, h); },
    resolve() { gl.bindFramebuffer(gl.READ_FRAMEBUFFER, multi); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, fbo); gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST); },
    free() { gl.deleteFramebuffer(fbo); gl.deleteTexture(tex); if (multi) gl.deleteFramebuffer(multi); buffers.forEach((rb) => gl.deleteRenderbuffer(rb)); },
  };
}
