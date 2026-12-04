/**
 * Flowchart node silhouettes, modelled on dsh-flowchart's shape registry.
 * Shapes fill the node box exactly so edge anchors at the box edge sit on the
 * silhouette; every descriptor is pure data shared by the canvas and tests.
 */

const main = (tag, attrs) => ({ tag, className: 'shape-main', attrs })
const inner = (tag, attrs) => ({ tag, className: 'shape-inner', attrs })

export function nodeShapeParts(shape, w, h) {
  const width = Number(w) || 240
  const height = Number(h) || 88
  switch (shape) {
    case 'stadium':
      return [main('rect', { x: 0, y: 0, width, height, rx: height / 2 })]
    case 'subroutine':
      return [
        main('rect', { x: 0, y: 0, width, height, rx: 8 }),
        inner('rect', { x: 7, y: 7, width: width - 14, height: height - 14, rx: 5 }),
      ]
    case 'cylinder': {
      const ry = Math.min(14, height * 0.16)
      return [
        main('path', {
          d: `M0,${ry} A${width / 2},${ry} 0 0 0 ${width},${ry} L${width},${height - ry} A${width / 2},${ry} 0 0 1 0,${height - ry} Z`,
        }),
        main('ellipse', { cx: width / 2, cy: ry, rx: width / 2, ry }),
      ]
    }
    case 'circle':
      return [main('ellipse', { cx: width / 2, cy: height / 2, rx: width / 2, ry: height / 2 })]
    case 'doubleCircle':
      return [
        main('ellipse', { cx: width / 2, cy: height / 2, rx: width / 2, ry: height / 2 }),
        inner('ellipse', { cx: width / 2, cy: height / 2, rx: width * 0.36, ry: height * 0.36 }),
      ]
    case 'diamond':
      return [main('polygon', { points: `${width / 2},0 ${width},${height / 2} ${width / 2},${height} 0,${height / 2}` })]
    case 'hexagon':
      return [
        main('polygon', {
          points: `${width * 0.18},0 ${width * 0.82},0 ${width},${height / 2} ${width * 0.82},${height} ${width * 0.18},${height} 0,${height / 2}`,
        }),
      ]
    case 'parallelogram':
      return [
        main('polygon', {
          points: `${width * 0.2},0 ${width},0 ${width * 0.8},${height} 0,${height}`,
        }),
      ]
    case 'parallelogramAlt':
      return [
        main('polygon', {
          points: `0,0 ${width * 0.8},0 ${width},${height} ${width * 0.2},${height}`,
        }),
      ]
    case 'trapezoid':
      return [
        main('polygon', {
          points: `${width * 0.2},0 ${width * 0.8},0 ${width},${height} 0,${height}`,
        }),
      ]
    case 'trapezoidAlt':
      return [
        main('polygon', {
          points: `0,0 ${width},0 ${width * 0.8},${height} ${width * 0.2},${height}`,
        }),
      ]
    case 'asymmetric':
      return [
        main('polygon', {
          points: `0,${height / 2} ${width * 0.2},0 ${width},0 ${width},${height} ${width * 0.2},${height}`,
        }),
      ]
    case 'document':
      return [
        main('path', {
          d: `M0,0 H${width} V${height - 20} C${width * 0.82},${height - 6} ${width * 0.62},${height - 32} ${width * 0.5},${height - 16} C${width * 0.36},${height - 2} ${width * 0.18},${height - 30} 0,${height - 16} Z`,
        }),
      ]
    case 'delay':
      return [
        main('path', {
          d: `M0,0 H${width - height / 2} A${height / 2},${height / 2} 0 0 1 ${width - height / 2},${height} H0 Z`,
        }),
      ]
    case 'note':
      return [
        main('path', { d: `M0,0 H${width - 24} L${width},24 V${height} H0 Z` }),
        inner('path', { d: `M${width - 24},0 V24 H${width}` }),
      ]
    case 'rectangle':
      return [main('rect', { x: 0, y: 0, width, height, rx: 4 })]
    case 'rounded':
    default:
      return [main('rect', { x: 0, y: 0, width, height, rx: 16 })]
  }
}
