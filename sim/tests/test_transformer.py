import math

from sim import transformer as tx


def test_rated_load_gives_reference_hot_spot_and_unit_ageing():
    s = tx.steady_state(1.0, 20.0)
    assert math.isclose(s.hot_spot_c(), 20.0 + 55.0 + 23.0)
    assert math.isclose(tx.relative_ageing(s.hot_spot_c()), 1.0)


def test_ageing_doubles_every_six_degrees():
    assert math.isclose(tx.relative_ageing(104.0) / tx.relative_ageing(98.0), 2.0)


def test_steady_state_is_a_fixed_point():
    for k in (0.3, 1.0, 1.4):
        s = tx.steady_state(k, -3.0)
        n = tx.step(s, k, -3.0, 10 / 60)
        assert math.isclose(n.top_oil_c, s.top_oil_c, abs_tol=1e-9)
        assert math.isclose(n.hot_spot_c(), s.hot_spot_c(), abs_tol=1e-9)


def test_step_converges_to_steady_state():
    s = tx.steady_state(0.0, -3.0)
    for _ in range(int(20 * 60 / (10 / 60))):  # 20 h of 10 s steps
        s = tx.step(s, 1.2, -3.0, 10 / 60)
    target = tx.steady_state(1.2, -3.0)
    assert abs(s.hot_spot_c() - target.hot_spot_c()) < 0.5


def test_overload_heats_faster_than_rated():
    a = b = tx.steady_state(0.5, 0.0)
    for _ in range(60):
        a = tx.step(a, 1.0, 0.0, 1.0)
        b = tx.step(b, 1.5, 0.0, 1.0)
    assert b.hot_spot_c() > a.hot_spot_c() + 10


def test_cut_cools_towards_ambient():
    s = tx.de_energised(tx.steady_state(0.8, -3.0), -3.0, 3 * 60)
    assert -3.0 < s.top_oil_c < tx.steady_state(0.8, -3.0).top_oil_c
    assert s.dh1_k < 1e-6
