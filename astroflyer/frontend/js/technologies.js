// Technologies: on/off switches for the propagator's two own techniques, covariance-steered
// stepping and ECR-MF (certified multi-fidelity gravity), and what each did in a run.
// The switches edit the same propagator settings as the inspector, so both always agree.

const R_EARTH_EQ_KM = 6378.137;

// What the engine supports each technique with; mirrors steerable() and fullModel() in mission.js.
const STEERABLE = ['RKF78', 'BS'];
const FULL_MODEL = 'coupled';

// Whether each technique is on (and would reach the engine) and whether it can be turned on.
export function technologyState(mission) {
    const prop = mission.propagator;
    const burns = mission.burns?.length ?? 0;
    return {
        steering: {
            on: STEERABLE.includes(prop.method) && prop.steering === 'covariance' && burns === 0,
            available: burns === 0,
            reason: burns ? 'Covariance steering runs without burns: its uncertainty does not carry across a burn. Remove the burns to turn it on.' : '',
        },
        ecrMf: {
            on: prop.model === FULL_MODEL && prop.fidelity === 'ecr_mf',
            available: true,
            reason: '',
        },
    };
}

// The propagator with one technique turned on or off. Turning one on also picks the integrator
// or force model it needs, so the switch always takes effect on the next run.
export function withTechnology(propagator, key, on) {
    if (key === 'steering') {
        if (!on) return { ...propagator, steering: 'none' };
        return { ...propagator, steering: 'covariance', method: STEERABLE.includes(propagator.method) ? propagator.method : 'RKF78' };
    }
    if (key === 'ecrMf') {
        if (!on) return { ...propagator, fidelity: 'full' };
        return { ...propagator, fidelity: 'ecr_mf', model: FULL_MODEL };
    }
    throw new Error(`Unknown technology: ${key}`);
}

// What each technique did in a run, from the engine's innovations_suite; null where it did not run.
export function technologyReport(payload) {
    const suite = payload?.innovations_suite ?? {};
    const steer = suite.covariance_steered_stepping ?? null;
    const ecr = suite.ecr_mf ?? null;
    const alt = (m) => (m == null ? null : Math.max(0, m / 1000 - R_EARTH_EQ_KM));
    return {
        steering: steer && {
            acceptedSteps: steer.accepted_steps,
            limitedSteps: steer.limited_steps,
            maxGrowthPct: Math.round(10000 * steer.max_step_sigma_growth) / 100,
            limitPct: Math.round(10000 * steer.eta) / 100,
        },
        ecrMf: ecr && {
            tiers: ecr.tiers.map((t) => ({
                degree: t.gravity_degree,
                fromAltKm: alt(t.r_inner_m),
                toAltKm: alt(t.r_outer_m),
                boundMs2: t.omitted_bound_ms2,
            })),
            switches: ecr.switches.length,
            limitMs2: ecr.epsilon_ms2,
            maxBoundMs2: Math.max(...ecr.tiers.map((t) => t.omitted_bound_ms2)),
        },
    };
}
