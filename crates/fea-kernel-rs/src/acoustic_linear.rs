use crate::fluid_1d::C64;
use faer::linalg::solvers::Solve;
use faer::sparse::{SparseColMat, Triplet};
use faer::Col;

/// Solves dense complex linear system A * x = b using Gaussian elimination with partial pivoting.
pub(crate) fn solve_complex_dense(n: usize, a_in: &[C64], b_in: &[C64]) -> Result<Vec<C64>, String> {
    let mut a = a_in.to_vec();
    let mut b = b_in.to_vec();

    for col in 0..n {
        let mut piv_row = col;
        let mut piv_mag = a[col * n + col].abs();
        for r in (col + 1)..n {
            let m = a[r * n + col].abs();
            if m > piv_mag {
                piv_mag = m;
                piv_row = r;
            }
        }
        if piv_mag < 1e-24 {
            return Err("Singular acoustic admittance at this frequency; use a physically damped/terminated model or separate frequency.".into());
        } else if piv_row != col {
            for c in col..n {
                a.swap(col * n + c, piv_row * n + c);
            }
            b.swap(col, piv_row);
        }

        let diag = a[col * n + col];
        for r in (col + 1)..n {
            let factor = a[r * n + col].div(diag);
            if factor.abs() < 1e-30 { continue; }
            for c in (col + 1)..n {
                let sub = factor.mul(a[col * n + c]);
                a[r * n + c] = a[r * n + c].sub(sub);
            }
            b[r] = b[r].sub(factor.mul(b[col]));
        }
    }

    let mut x = vec![C64::default(); n];
    for r in (0..n).rev() {
        let mut sum = b[r];
        for c in (r + 1)..n {
            sum = sum.sub(a[r * n + c].mul(x[c]));
        }
        x[r] = sum.div(a[r * n + r]);
    }
    Ok(x)
}


/// Solves an N x N sparse complex linear system (Ar + i*Ai)(xr + i*xi) = (br + i*bi)
/// via exact real-equivalent 2N x 2N sparse LU factorization (`faer::sp_lu()`),
/// scaling cleanly to 1,500+ node industrial plant piping networks in milliseconds.
pub(crate) fn solve_complex_sparse_faer(
    n: usize,
    entries: &[(usize, usize, C64)],
    b_in: &[C64],
) -> Result<Vec<C64>, String> {
    let dim = 2 * n;
    let mut trips: Vec<Triplet<usize, usize, f64>> = Vec::with_capacity(entries.len() * 4 + dim);
    for &(r, c, z) in entries {
        if z.re.abs() > 1e-30 {
            trips.push(Triplet::new(r, c, z.re));
            trips.push(Triplet::new(n + r, n + c, z.re));
        }
        if z.im.abs() > 1e-30 {
            trips.push(Triplet::new(r, n + c, -z.im));
            trips.push(Triplet::new(n + r, c, z.im));
        }
    }


    let mat = SparseColMat::<usize, f64>::try_new_from_triplets(dim, dim, &trips)
        .map_err(|e| format!("Acoustic 2N sparse matrix assembly failed: {e:?}"))?;
    let lu = mat
        .sp_lu()
        .map_err(|e| format!("Acoustic 2N sparse LU factorization failed: {e:?}"))?;
    let rhs = Col::<f64>::from_fn(dim, |idx| if idx < n { b_in[idx].re } else { b_in[idx - n].im });
    let sol = lu.solve(&rhs);

    Ok((0..n).map(|i| C64::new(sol[i], sol[n + i])).collect())
}
