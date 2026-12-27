vec4 tr(vec2 uv, float p) {
  float stripe = fract(uv.x * 12.0);
  return stripe < p ? B(uv) : A(uv);
}
