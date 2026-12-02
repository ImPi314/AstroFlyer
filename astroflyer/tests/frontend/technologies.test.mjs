// The Technologies tab: on/off switches for covariance-steered stepping and ECR-MF, and what
// each one did in the last run. The switches must reach the engine request, and a readout
// must never claim a technology ran when the engine reports it did not.
// Run with: node --test astroflyer/tests/frontend/technologies.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { defaultMission, toPropagateRequest } from '../../frontend/js/mission.js';
import { technologyState, withTechnology, technologyReport } from '../../frontend/js/technologies.js';

const mission = (propagator = {}, burns = []) => ({
    ...structuredClone(defaultMission), propagator: { ...defaultMission.propagator, ...propagator }, burns,
});

test('both technologies start off', () => {
    const state = technologyState(mission());
    assert.equal(state.steering.on, false);
    assert.equal(state.ecrMf.on, false);
});

test('turning steering on reaches the engine, switching to an integrator that supports it', () => {
    const m = mission({ method: 'DOP853' });
    const prop = withTechnology(m.propagator, 'steering', true);
    assert.equal(prop.steering, 'covariance');
    assert.equal(prop.method, 'RKF78');
    assert.equal(toPropagateRequest({ ...m, propagator: prop }).steering, 'covariance');
    assert.equal(technologyState({ ...m, propagator: prop }).steering.on, true);
});

test('steering on keeps an integrator that already supports it', () => {
    assert.equal(withTechnology(mission({ method: 'BS' }).propagator, 'steering', true).method, 'BS');
});

test('turning steering off removes it from the request', () => {
    const m = mission({ method: 'RKF78', steering: 'covariance' });
    const prop = withTechnology(m.propagator, 'steering', false);
    assert.equal(prop.steering, 'none');
    assert.equal(prop.method, 'RKF78');
    assert.equal('steering' in toPropagateRequest({ ...m, propagator: prop }), false);
});

test('turning ECR-MF on reaches the engine, switching to the full force model', () => {
    const m = mission({ model: 'j2' });
    const prop = withTechnology(m.propagator, 'ecrMf', true);
    assert.equal(prop.fidelity, 'ecr_mf');
    assert.equal(prop.model, 'coupled');
    assert.equal(toPropagateRequest({ ...m, propagator: prop }).fidelity, 'ecr_mf');
    assert.equal(technologyState({ ...m, propagator: prop }).ecrMf.on, true);
});

test('turning ECR-MF off sends full fidelity', () => {
    const m = mission({ fidelity: 'ecr_mf' });
    const prop = withTechnology(m.propagator, 'ecrMf', false);
    assert.equal(prop.fidelity, 'full');
    assert.equal(toPropagateRequest({ ...m, propagator: prop }).fidelity, 'full');
});

test('a setting the engine would ignore does not show as on', () => {
    // Steering is only sent for RKF78 and BS; ECR-MF only for the full model.
    const state = technologyState(mission({ method: 'DOP853', steering: 'covariance', model: 'j2', fidelity: 'ecr_mf' }));
    assert.equal(state.steering.on, false);
    assert.equal(state.ecrMf.on, false);
});

test('steering cannot be turned on while the mission has burns, and says why', () => {
    const state = technologyState(mission({}, [{ name: 'Burn 1' }]));
    assert.equal(state.steering.available, false);
    assert.match(state.steering.reason, /burn/i);
    assert.equal(state.ecrMf.available, true);
});

test('an unknown technology is refused', () => {
    assert.throws(() => withTechnology(defaultMission.propagator, 'autopilot', true));
});

const suite = {
    covariance_steered_stepping: { accepted_steps: 812, limited_steps: 97, max_step_sigma_growth: 0.0199, eta: 0.02 },
    ecr_mf: {
        epsilon_ms2: 1e-10,
        tiers: [
            { r_inner_m: 0, r_outer_m: 8378137, gravity_degree: 8, omitted_bound_ms2: 4e-11 },
            { r_inner_m: 8378137, r_outer_m: 26378137, gravity_degree: 4, omitted_bound_ms2: 6e-11 },
            { r_inner_m: 26378137, r_outer_m: null, gravity_degree: 2, omitted_bound_ms2: 9e-11 },
        ],
        switches: [{ t_s: 100 }, { t_s: 200 }, { t_s: 300 }, { t_s: 400 }],
    },
};

test('the readout reports what each technology did in the run', () => {
    const report = technologyReport({ innovations_suite: suite });
    assert.deepEqual(report.steering, { acceptedSteps: 812, limitedSteps: 97, maxGrowthPct: 1.99, limitPct: 2 });
    assert.equal(report.ecrMf.switches, 4);
    assert.equal(report.ecrMf.limitMs2, 1e-10);
    assert.equal(report.ecrMf.maxBoundMs2, 9e-11);
    assert.deepEqual(report.ecrMf.tiers.map((t) => t.degree), [8, 4, 2]);
    // Altitudes above the equatorial radius, in km; the outer tier is open
    assert.equal(Math.round(report.ecrMf.tiers[1].fromAltKm), 2000);
    assert.equal(Math.round(report.ecrMf.tiers[1].toAltKm), 20000);
    assert.equal(report.ecrMf.tiers[2].toAltKm, null);
});

test('a plain run reports neither technology', () => {
    assert.deepEqual(technologyReport({ innovations_suite: { covariance_steered_stepping: null, ecr_mf: null } }), { steering: null, ecrMf: null });
    assert.deepEqual(technologyReport({}), { steering: null, ecrMf: null });
});

import { readFileSync } from 'node:fs';
import { fromPayload } from '../../frontend/js/results.js';

test('the run result carries the technologies readout for the tab', () => {
    const escape = JSON.parse(readFileSync(new URL('./fixtures/escape_payload.json', import.meta.url)));
    assert.deepEqual(fromPayload(escape).technologies, technologyReport(escape));
    const steered = fromPayload({ ...escape, innovations_suite: suite });
    assert.equal(steered.technologies.steering.acceptedSteps, 812);
});

test('the Analysis workspace has a Technologies tab that works before the first run', () => {
    const tools = readFileSync(new URL('../../frontend/js/tools.js', import.meta.url), 'utf8');
    assert.match(tools, /\['technologies', 'Technologies'\]/);
    assert.match(tools, /needsRun = !\['script', 'technologies'\]\.includes\(current\)/);
});
