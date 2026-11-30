// Radius in the same units as the fitted map span (metres or image pixels).
export function endpointRadius(fittedSpan) {
  return fittedSpan * 0.0168;
}
