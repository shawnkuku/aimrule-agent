/**
 * Flowchart node silhouettes, modelled on dsh-flowchart's shape registry.
 * Every descriptor is pure data so the canvas and tests can share it.
 */

const main = (tag, attrs) => ({ tag, className: 'shape-main', attrs })
const inner = (tag, attrs) => ({ tag, className: 'shape-inner', attrs })

export function nodeShapeParts(shape, w, h) {
  const width = Number(w) || 240
  const height = Number(h) || 88
  switch (shape) {
    case 'stadium':
      return [main('rect', { x: 1, y: 1, width: width - 2, height: height - 2, rx: (height - 2) / 2 })]
    case 'subroutine':
      return [
        main('rect', { x: 1, y: 1, width: width - 2, height: height - 2, rx: 8 }),
        inner('rect', { x: 8, y: 8, width: width - 16, height: height - 16, rx: 5 }),
      ]
    case 'cylinder': {
      const ry = Math.min(14, height * 0.16)
      return [
        main('path', {
          d: `M1,${ry} A${width / 2},${ry} 0 0 0 ${width - 1},${ry} L${width - 1},${height - ry} A${width / 2},${ry} 0 0 1 1,${height - ry} Z`,
        }),
        main('ellipse', { cx: width / 2, cy: ry, rx: (width - 2) / 2, ry }),
      ]
    }
    case 'circle':
      return [main('ellipse', { cx: width / 2, cy: height / 2, rx: (width - 2) / 2, ry: (height - 2) / 2 })]
    case 'doubleCircle':
      return [
        main('ellipse', { cx: width / 2, cy: height / 2, rx: (width - 2) / 2, ry: (height - 2) / 2 }),
        inner('ellipse', { cx: width / 2, cy: height / 2, rx: width * 0.36, ry: height * 0.36 }),
      ]
    case 'diamond':
      return [main('polygon', { points: `${width / 2},1 ${width - 1},${height / 2} ${width / 2},${height - 1} 1,${height / 2}` })]
    case 'hexagon':
      return [
        main('polygon', {
          points: `${width * 0.18},1 ${width * 0.82},1 ${width - 1},${height / 2} ${width * 0.82},${height - 1} ${width * 0.18},${height - 1} 1,${height / 2}`,
        }),
      ]
    case 'parallelogram':
      return [
        main('polygon', {
          points: `${width * 0.2},1 ${width - 1},1 ${width * 0.8},${height - 1} 1,${height - 1}`,
        }),
      ]
    case 'parallelogramAlt':
      return [
        main('polygon', {
          points: `1,1 ${width * 0.8},1 ${width - 1},${height - 1} ${width * 0.2},${height - 1}`,
        }),
      ]
    case 'trapezoid':
      return [
        main('polygon', {
          points: `${width * 0.2},1 ${width * 0.8},1 ${width - 1},${height - 1} 1,${height - 1}`,
        }),
      ]
    case 'trapezoidAlt':
      return [
        main('polygon', {
          points: `1,1 ${width - 1},1 ${width * 0.8},${height - 1} ${width * 0.2},${height - 1}`,
        }),
      ]
    case 'asymmetric':
      return [
        main('polygon', {
          points: `1,${height / 2} ${width * 0.2},1 ${width - 1},1 ${width - 1},${height - 1} ${width * 0.2},${height - 1}`,
        }),
      ]
    case 'document':
      return [
        main('path', {
          d: `M1,1 H${width - 1} V${height - 20} C${width * 0.82},${height - 6} ${width * 0.62},${height - 32} ${width * 0.5},${height - 16} C${width * 0.36},${height - 2} ${width * 0.18},${height - 30} 1,${height - 16} Z`,
        }),
      ]
    case 'delay':
      return [
        main('path', {
          d: `M1,1 H${width - height / 2} A${(height - 2) / 2},${(height - 2) / 2} 0 0 1 ${width - height / 2},${height - 1} H1 Z`,
        }),
      ]
    case 'note':
      return [
        main('path', { d: `M1,1 H${width - 24} L${width - 1},24 V${height - 1} H1 Z` }),
        inner('path', { d: `M${width - 24},1 V24 H${width - 1}` }),
      ]
    case 'rectangle':
      return [main('rect', { x: 1, y: 1, width: width - 2, height: height - 2, rx: 4 })]
    case 'rounded':
    default:
      return [main('rect', { x: 1, y: 1, width: width - 2, height: height - 2, rx: 16 })]
  }
}
