/**
 * Clean-room Brent's root-finding algorithm (Brent 1973, Ch. 4) for a scalar
 * continuous function `fn` on a bracketed interval `[a, b]` where `fn(a)` and
 * `fn(b)` have opposite signs (or either endpoint is already zero).
 *
 * Returns `null` if endpoints do not bracket a root or non-finite values arise.
 */
export function brentRoot(
  fn: (x: number) => number,
  aInit: number,
  bInit: number,
  options?: {
    readonly fa?: number;
    readonly fb?: number;
    readonly tolerance?: number;
    readonly maxIterations?: number;
  },
): number | null {
  let a = aInit;
  let b = bInit;
  let fa = options?.fa ?? fn(a);
  let fb = options?.fb ?? fn(b);
  const tol = options?.tolerance ?? 1e-9;
  const maxIterations = options?.maxIterations ?? 100;

  if (!Number.isFinite(fa) || !Number.isFinite(fb)) {
    return null;
  }
  if (fa === 0) {
    return a;
  }
  if (fb === 0) {
    return b;
  }
  if ((fa > 0 && fb > 0) || (fa < 0 && fb < 0)) {
    return null;
  }

  let c = a;
  let fc = fa;
  let d = b - a;
  let e = d;

  for (let iter = 0; iter < maxIterations; iter++) {
    if ((fb > 0 && fc > 0) || (fb < 0 && fc < 0)) {
      c = a;
      fc = fa;
      d = b - a;
      e = d;
    }

    if (Math.abs(fc) < Math.abs(fb)) {
      a = b;
      b = c;
      c = a;
      fa = fb;
      fb = fc;
      fc = fa;
    }

    const tol1 = 2 * Number.EPSILON * Math.abs(b) + 0.5 * tol;
    const xm = 0.5 * (c - b);

    if (Math.abs(xm) <= tol1 || fb === 0) {
      return b;
    }

    if (Math.abs(e) >= tol1 && Math.abs(fa) > Math.abs(fb)) {
      const s = fb / fa;
      let p: number;
      let q: number;

      if (a === c) {
        p = 2 * xm * s;
        q = 1 - s;
      } else {
        const qRatio = fa / fc;
        const rRatio = fb / fc;
        p = s * (2 * xm * qRatio * (qRatio - rRatio) - (b - a) * (rRatio - 1));
        q = (qRatio - 1) * (rRatio - 1) * (s - 1);
      }

      if (p > 0) {
        q = -q;
      } else {
        p = -p;
      }

      if (
        2 * p <
        Math.min(3 * xm * q - Math.abs(tol1 * q), Math.abs(e * q))
      ) {
        e = d;
        d = p / q;
      } else {
        d = xm;
        e = d;
      }
    } else {
      d = xm;
      e = d;
    }

    a = b;
    fa = fb;

    if (Math.abs(d) > tol1) {
      b += d;
    } else {
      b += xm > 0 ? tol1 : -tol1;
    }

    fb = fn(b);
    if (!Number.isFinite(fb)) {
      return null;
    }
  }

  return b;
}

const GOLDEN_RATIO_COMPLEMENT = 0.3819660112501051; // (3 - sqrt(5)) / 2

/**
 * Brent's 1D minimization on `[a, b]` (Brent 1973, Ch. 5), evaluated in local
 * offset coordinates `u = x - a` so large-magnitude domains such as Julian Dates
 * (`~2.46e6`) preserve full sub-second stopping precision.
 * To maximize `fn(x)`, pass `kind: "max"`.
 */
export function brentExtremum(
  fn: (x: number) => number,
  aInit: number,
  bInit: number,
  kind: "min" | "max",
  options?: {
    readonly tolerance?: number;
    readonly maxIterations?: number;
  },
): { readonly x: number; readonly value: number } {
  const origin = Math.min(aInit, bInit);
  const span = Math.max(aInit, bInit) - origin;
  const sign = kind === "min" ? 1 : -1;
  const evalObj = (u: number): number => sign * fn(origin + u);
  const tol = options?.tolerance ?? 1e-7;
  const maxIterations = options?.maxIterations ?? 80;
  const epsFloor = 4 * Number.EPSILON * Math.max(1, Math.abs(origin));

  let a = 0;
  let b = span;
  let x = GOLDEN_RATIO_COMPLEMENT * span;
  let w = x;
  let v = x;
  let fx = evalObj(x);
  let fw = fx;
  let fv = fx;
  let d = 0;
  let e = 0;

  for (let iter = 0; iter < maxIterations; iter++) {
    const xm = 0.5 * (a + b);
    const tol1 = Math.max(tol, epsFloor);
    const tol2 = 2 * tol1;

    if (Math.abs(x - xm) <= tol2 - 0.5 * (b - a)) {
      break;
    }

    let useGolden = true;
    if (Math.abs(e) > tol1) {
      const r = (x - w) * (fx - fv);
      let q = (x - v) * (fx - fw);
      let p = (x - v) * q - (x - w) * r;
      q = 2 * (q - r);
      if (q > 0) {
        p = -p;
      } else {
        q = -q;
      }
      const etemp = e;
      e = d;

      if (
        Math.abs(p) < Math.abs(0.5 * q * etemp) &&
        p > q * (a - x) &&
        p < q * (b - x)
      ) {
        d = p / q;
        const uTrial = x + d;
        if (uTrial - a < tol2 || b - uTrial < tol2) {
          d = x < xm ? tol1 : -tol1;
        }
        useGolden = false;
      }
    }

    if (useGolden) {
      e = x < xm ? b - x : a - x;
      d = GOLDEN_RATIO_COMPLEMENT * e;
    }

    const u =
      Math.abs(d) >= tol1 ? x + d : x + (d > 0 ? tol1 : -tol1);
    const fu = evalObj(u);

    if (fu <= fx) {
      if (u < x) {
        b = x;
      } else {
        a = x;
      }
      v = w;
      fv = fw;
      w = x;
      fw = fx;
      x = u;
      fx = fu;
    } else {
      if (u < x) {
        a = u;
      } else {
        b = u;
      }
      if (fu <= fw || w === x) {
        v = w;
        fv = fw;
        w = u;
        fw = fu;
      } else if (fu <= fv || v === x || v === w) {
        v = u;
        fv = fu;
      }
    }
  }

  return { x: origin + x, value: sign * fx };
}
