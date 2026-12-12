import type { ProfileShapeKind, ProfileShapeLayer } from "@/types/profile-maker";

const STAR_POINTS = 5;
const STAR_INNER_RATIO = 0.38196601125;
const MAX_SHAPE_PATH_CACHE = 256;
const shapePathCache = new Map<string, Path2D>();

function buildShapePath(shape: ProfileShapeKind, w: number, h: number): Path2D {
  const path = new Path2D();
  if (w === 0 || h === 0) return path;

  const hw = w / 2;
  const hh = h / 2;

  switch (shape) {
    case "circle": {
      path.ellipse(0, 0, hw, hh, 0, 0, Math.PI * 2);
      path.closePath();
      return path;
    }

    case "square": {
      path.rect(-hw, -hh, w, h);
      return path;
    }

    case "star": {
      const totalVertices = STAR_POINTS * 2;
      for (let i = 0; i < totalVertices; i += 1) {
        const angle = -Math.PI / 2 + (i * Math.PI) / STAR_POINTS;
        const radiusScale = i % 2 === 0 ? 1 : STAR_INNER_RATIO;
        const x = Math.cos(angle) * hw * radiusScale;
        const y = Math.sin(angle) * hh * radiusScale;
        if (i === 0) {
          path.moveTo(x, y);
        } else {
          path.lineTo(x, y);
        }
      }
      path.closePath();
      return path;
    }

    case "heart": {
      path.moveTo(0, -0.42 * hh);
      path.bezierCurveTo(0.15 * hw, -1.08 * hh, hw, -1.08 * hh, hw, -0.24 * hh);
      path.bezierCurveTo(hw, 0.28 * hh, 0.45 * hw, 0.68 * hh, 0, 0.96 * hh);
      path.bezierCurveTo(-0.45 * hw, 0.68 * hh, -hw, 0.28 * hh, -hw, -0.24 * hh);
      path.bezierCurveTo(-hw, -1.08 * hh, -0.15 * hw, -1.08 * hh, 0, -0.42 * hh);
      path.closePath();
      return path;
    }

    case "speechBubble": {
      const tailHeight = Math.min(h * 0.28, Math.max(h * 0.2, 0));
      const bodyBottom = hh - tailHeight;
      const bodyHeight = Math.max(0, bodyBottom - -hh);
      const radius = Math.max(0, Math.min(hw * 0.22, bodyHeight * 0.28));
      const flatWidth = Math.max(0, w - radius * 2);

      const tailWidth = Math.min(flatWidth * 0.45, w * 0.22);
      const tailRightX = -flatWidth * 0.04;
      const tailLeftX = Math.max(-hw + radius, tailRightX - tailWidth);
      const tailTipX = Math.max(-hw + radius * 0.5, tailLeftX - tailWidth * 0.25);

      path.moveTo(-hw + radius, -hh);
      path.lineTo(hw - radius, -hh);
      path.quadraticCurveTo(hw, -hh, hw, -hh + radius);
      path.lineTo(hw, bodyBottom - radius);
      path.quadraticCurveTo(hw, bodyBottom, hw - radius, bodyBottom);

      if (tailWidth > 0 && tailHeight > 0) {
        path.lineTo(tailRightX, bodyBottom);
        path.lineTo(tailTipX, hh);
        path.lineTo(tailLeftX, bodyBottom);
      }

      path.lineTo(-hw + radius, bodyBottom);
      path.quadraticCurveTo(-hw, bodyBottom, -hw, bodyBottom - radius);
      path.lineTo(-hw, -hh + radius);
      path.quadraticCurveTo(-hw, -hh, -hw + radius, -hh);
      path.closePath();
      return path;
    }
  }
}

/**
 * Builds a Path2D centered at (0, 0) within [-width / 2, width / 2] x [-height / 2, height / 2].
 */
export function createShapePath(shape: ProfileShapeKind, width: number, height: number): Path2D {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const cacheKey = `${shape}:${w}:${h}`;
  const cached = shapePathCache.get(cacheKey);
  if (cached) {
    shapePathCache.delete(cacheKey);
    shapePathCache.set(cacheKey, cached);
    return cached;
  }

  const path = buildShapePath(shape, w, h);
  if (w > 0 && h > 0) {
    if (shapePathCache.size >= MAX_SHAPE_PATH_CACHE) {
      const oldestKey = shapePathCache.keys().next().value;
      if (oldestKey !== undefined) {
        shapePathCache.delete(oldestKey);
      }
    }
    shapePathCache.set(cacheKey, path);
  }
  return path;
}

/**
 * Renders a shape layer in local layer coordinates (already translated/rotated/scaled).
 */
export function drawShapeLayer(ctx: CanvasRenderingContext2D, layer: ProfileShapeLayer): void {
  const path = createShapePath(layer.shape, layer.width, layer.height);
  ctx.fillStyle = layer.fillColor;
  ctx.fill(path);

  if (Number.isFinite(layer.outlineThickness) && layer.outlineThickness > 0) {
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.lineWidth = layer.outlineThickness * 16;
    ctx.strokeStyle = layer.outlineColor;
    ctx.stroke(path);
  }
}
