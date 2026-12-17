import numpy as np
import pytest

from sim import home


def params(n: int = 5, seed: int = 0) -> home.ThermalParams:
    rng = np.random.default_rng(seed)
    ua = rng.uniform(0.025, 0.04, n)
    return home.ThermalParams(ua=ua, ca=rng.uniform(0.04, 0.07, n), hm=rng.uniform(0.08, 0.15, n),
                              cm=ua * rng.uniform(4, 8, n))


def test_steady_state_is_a_fixed_point():
    p = params()
    q = np.full(5, 1.2)
    x = home.steady_state(p, q, -3.0)
    d = home.discretise(p, 10 / 3600)
    np.testing.assert_allclose(home.step(x, d, q, -3.0), x, atol=1e-9)


def test_exact_discretisation_composes():
    p = params()
    q = np.full(5, 1.5)
    x0 = np.tile([[8.0, 11.0]], (5, 1))
    one = home.step(x0, home.discretise(p, 0.5), q, -5.0)
    half = home.discretise(p, 0.25)
    two = home.step(home.step(x0, half, q, -5.0), half, q, -5.0)
    np.testing.assert_allclose(one, two, atol=1e-9)


def test_energy_balance():
    """Heat in = change in stored energy + heat lost to outside."""
    p = params()
    q = np.array([0.0, 1.0, 1.5, 2.0, 1.5])
    t_out = -4.0
    dt_h = 1 / 3600
    d = home.discretise(p, dt_h)
    x = np.tile([[9.0, 12.0]], (5, 1))
    e0 = home.stored_energy_kwh(p, x)
    lost = np.zeros(5)
    for _ in range(2 * 3600):
        x1 = home.step(x, d, q, t_out)
        lost += p.ua * ((x[:, 0] + x1[:, 0]) / 2 - t_out) * dt_h
        x = x1
    gained = home.stored_energy_kwh(p, x) - e0
    np.testing.assert_allclose(q * 2.0, gained + lost, rtol=1e-4, atol=1e-5)


def test_room_cools_without_heat_and_warms_with_it():
    p = params()
    x = np.tile([[18.0, 17.0]], (5, 1))
    cold = home.step(x, home.discretise(p, 3.0), np.zeros(5), -3.0)
    assert (cold[:, 0] < 18.0).all() and (cold[:, 0] > -3.0).all()
    warm = home.step(cold, home.discretise(p, 0.5), np.full(5, 1.5), -3.0)
    assert (warm[:, 0] > cold[:, 0]).all()


def test_cooling_rate_matches_labelled_assumption():
    """About 1 degC lost every 12-25 min for a room near 18 degC at -2 degC outside."""
    p = params(n=200, seed=3)
    x = np.tile([[18.0, 18.0]], (200, 1))
    after = home.step(x, home.discretise(p, 1.0), np.zeros(200), -2.0)
    loss_per_h = 18.0 - after[:, 0]
    assert 2.0 < np.median(loss_per_h) < 5.5


@pytest.mark.parametrize("t,expected", [(10.0, True), (19.0, False), (23.0, False)])
def test_hysteresis(t, expected):
    w = home.update_wants(np.array([False]), np.array([t]), np.array([18.0]), np.array([20.0]))
    assert bool(w[0]) is expected
    w_on = home.update_wants(np.array([True]), np.array([t]), np.array([18.0]), np.array([20.0]))
    assert bool(w_on[0]) is (t <= 20.0)
