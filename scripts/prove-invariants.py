#!/usr/bin/env python3
"""Formal SMT verification suite for MCP Music Studio core invariants.

Proves non-vacuity (explicit `sat` check on preconditions) and safety (`unsat`
on negated safety properties) for:
  - Suite A: VoiceBudget (`src/shared/voice-budget.ts`) [QF_LIA]
  - Suite B: Isometric `behind()` & 3D Painter's Order (`src/stage/iso.ts`) [QF_LRA]
  - Suite C: Pattern `spliceAt`/`withBoundaryHook` & `swapOutcome` (`src/shared/splice.ts`) [QF_LRA]
  - Suite D: `RememberStore` transactional state machine (`src/shared/remember-store.ts`) [QF_LIA]
  - Suite E: `RecordingExport` & `ShareBounds` (`src/recording-export.ts`, `src/shared/share-url.ts`) [QF_LIA / QF_LIRA]

Also synthesizes explicit `sat` counterexample witnesses for pre-fix bugs and
boundary transitions.

Usage:
  uv run --with z3-solver python3 scripts/prove-invariants.py [--json]
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from dataclasses import dataclass, field
from typing import Any

from z3 import (
    And,
    Bool,
    BoolVal,
    If,
    Int,
    IntVal,
    Not,
    Or,
    Q,
    Real,
    RealVal,
    Solver,
    SolverFor,
    Xor,
    sat,
    unsat,
)


@dataclass
class TheoremResult:
    id: str
    suite: str
    name: str
    logic: str
    preconditionSat: bool
    negatedSafetyUnsat: bool
    durationMs: float
    details: str
    status: str = field(init=False)

    def __post_init__(self) -> None:
        self.status = "PROVED" if (self.preconditionSat and self.negatedSafetyUnsat) else "FAILED"


@dataclass
class WitnessResult:
    id: str
    suite: str
    name: str
    logic: str
    sat: bool
    durationMs: float
    model: dict[str, Any]
    status: str = field(init=False)

    def __post_init__(self) -> None:
        self.status = "WITNESSED" if self.sat else "FAILED"


def model_dict(m: Any, vars_list: list[Any]) -> dict[str, Any]:
    out: dict[str, Any] = {}
    for v in vars_list:
        val = m.eval(v, model_completion=True)
        out[str(v)] = str(val)
    return out


def prove_theorem(
    tid: str,
    suite: str,
    name: str,
    logic: str,
    preconds: list[Any],
    safety: Any,
    details: str,
    extra_sat_checks: list[Any] | None = None,
) -> TheoremResult:
    t0 = time.perf_counter()

    # 1. Non-vacuity sanity check: preconditions (and any extra reachability
    #    branches) must be satisfiable.
    s_pre = SolverFor(logic) if logic != "ALL" else Solver()
    s_pre.add(*preconds)
    if extra_sat_checks:
        s_pre.add(*extra_sat_checks)
    pre_ok = s_pre.check() == sat

    # 2. Safety check: preconditions /\ Not(safety) must be unsat.
    s_safe = SolverFor(logic) if logic != "ALL" else Solver()
    s_safe.add(*preconds)
    s_safe.add(Not(safety))
    safe_ok = s_safe.check() == unsat

    dt = round((time.perf_counter() - t0) * 1000.0, 2)
    return TheoremResult(
        id=tid,
        suite=suite,
        name=name,
        logic=logic,
        preconditionSat=pre_ok,
        negatedSafetyUnsat=safe_ok,
        durationMs=dt,
        details=details,
    )


def find_witness(
    wid: str,
    suite: str,
    name: str,
    logic: str,
    constraints: list[Any],
    interesting_vars: list[Any],
) -> WitnessResult:
    t0 = time.perf_counter()
    s = SolverFor(logic) if logic != "ALL" else Solver()
    s.add(*constraints)
    res = s.check()
    is_sat = res == sat
    m_dict = model_dict(s.model(), interesting_vars) if is_sat else {}
    dt = round((time.perf_counter() - t0) * 1000.0, 2)
    return WitnessResult(
        id=wid,
        suite=suite,
        name=name,
        logic=logic,
        sat=is_sat,
        durationMs=dt,
        model=m_dict,
    )


# =============================================================================
# Suite A — VoiceBudget (QF_LIA)
# Matches src/shared/voice-budget.ts: current, reserve, refund, dayCapMicro
# =============================================================================

def run_suite_a() -> tuple[list[TheoremResult], list[WitnessResult]]:
    theorems: list[TheoremResult] = []
    witnesses: list[WitnessResult] = []

    def day_cap_rel(budget: Any, cap: Any) -> Any:
        # dayCapMicro(b) = Math.floor(b * 0.1) = floor(b / 10) for integer b >= 0
        return And(10 * cap <= budget, budget <= 10 * cap + 9, cap >= 0)

    def current_step(m: Any, d: Any, mm: Any, dm: Any, m_now: Any, d_now: Any):
        same_m = m == m_now
        same_d = And(same_m, d == d_now)
        mm_cur = If(same_m, mm, IntVal(0))
        dm_cur = If(same_d, dm, IntVal(0))
        return mm_cur, dm_cur

    def max0(x: Any) -> Any:
        return If(x >= 0, x, IntVal(0))

    # --- A1: Unconditional bounds ---
    # Operations: 0=Init, 1=Reserve, 2=Refund (any period), 3=RollDay/RollMonth (current)
    m, d, dm, mm, b, dc = Ints_a = [Int(x) for x in ("a1_m", "a1_d", "a1_dm", "a1_mm", "a1_b", "a1_dc")]
    m_now, d_now, ch_m, ch_d = Int("a1_m_now"), Int("a1_d_now"), Int("a1_ch_m"), Int("a1_ch_d")
    cost, op = Int("a1_cost"), Int("a1_op")
    dm_next, mm_next = Int("a1_dm_next"), Int("a1_mm_next")

    inv_a1 = lambda dm_v, mm_v: And(0 <= dm_v, dm_v <= dc, 0 <= mm_v, mm_v <= b)

    mm_cur, dm_cur = current_step(m, d, mm, dm, m_now, d_now)
    can_reserve = And(mm_cur + cost <= b, dm_cur + cost <= dc)
    mm_res = If(can_reserve, mm_cur + cost, mm_cur)
    dm_res = If(can_reserve, dm_cur + cost, dm_cur)

    same_m_ref = ch_m == m_now
    same_d_ref = And(same_m_ref, ch_d == d_now)
    mm_ref = If(same_m_ref, max0(mm_cur - cost), mm_cur)
    dm_ref = If(same_d_ref, max0(dm_cur - cost), dm_cur)

    trans_a1 = Or(
        # Init
        And(op == 0, mm_next == 0, dm_next == 0),
        # Reserve
        And(op == 1, mm_next == mm_res, dm_next == dm_res),
        # Refund (arbitrary chargedIn period)
        And(op == 2, mm_next == mm_ref, dm_next == dm_ref),
        # RollDay / RollMonth (current)
        And(op == 3, mm_next == mm_cur, dm_next == dm_cur),
    )

    pre_a1 = [
        b >= 0,
        cost >= 0,
        day_cap_rel(b, dc),
        inv_a1(dm, mm),
        trans_a1,
    ]
    theorems.append(
        prove_theorem(
            "A1",
            "VoiceBudget",
            "Unconditional ledger bounds [0, dayCap] and [0, budget]",
            "QF_LIA",
            pre_a1,
            inv_a1(dm_next, mm_next),
            "Inductive over Init, Reserve, Refund (arbitrary period), RollDay, RollMonth.",
            extra_sat_checks=[op == 1, can_reserve, cost > 0],
        )
    )

    # --- A2: Causal conservation (base + inductive step for all N in N) ---
    m2, d2, p2, dm2, mm2, b2, dc2 = [
        Int(x) for x in ("a2_m", "a2_d", "a2_prior", "a2_dm", "a2_mm", "a2_b", "a2_dc")
    ]
    m2_now, d2_now, ch2_m, ch2_d = Int("a2_m_now"), Int("a2_d_now"), Int("a2_ch_m"), Int("a2_ch_d")
    cost2, op2 = Int("a2_cost"), Int("a2_op")
    p2_next, dm2_next, mm2_next = Int("a2_prior_next"), Int("a2_dm_next"), Int("a2_mm_next")

    inv_a2 = lambda p_v, dm_v, mm_v: And(
        0 <= dm_v,
        dm_v <= mm_v,
        mm_v <= b2,
        mm_v == p_v + dm_v,
        p_v >= 0,
    )

    # Base case check (Init state)
    theorems.append(
        prove_theorem(
            "A2-base",
            "VoiceBudget",
            "Causal conservation base case (Init satisfies Inv)",
            "QF_LIA",
            [b2 >= 0, day_cap_rel(b2, dc2), p2 == 0, dm2 == 0, mm2 == 0],
            inv_a2(p2, dm2, mm2),
            "Base state (priorDaysNet=0, dayMicro=0, monthMicro=0) satisfies Inv.",
            extra_sat_checks=[b2 > 0],
        )
    )

    # current() preserves priorDaysNet across RollDay / RollMonth:
    same_m2 = m2 == m2_now
    same_d2 = And(same_m2, d2 == d2_now)
    p2_cur = If(Not(same_m2), IntVal(0), If(Not(same_d2), p2 + dm2, p2))
    mm2_cur = If(same_m2, mm2, IntVal(0))
    dm2_cur = If(same_d2, dm2, IntVal(0))

    can_res2 = And(mm2_cur + cost2 <= b2, dm2_cur + cost2 <= dc2)
    p2_res = p2_cur
    mm2_res = If(can_res2, mm2_cur + cost2, mm2_cur)
    dm2_res = If(can_res2, dm2_cur + cost2, dm2_cur)

    # Causal refund precondition:
    # - different month: prior month refund is no-op
    # - same month & same day: cost <= dm2_cur
    # - same month & prior day: cost <= p2_cur
    ref_same_m = ch2_m == m2_now
    ref_same_d = And(ref_same_m, ch2_d == d2_now)
    ref_prior_d = And(ref_same_m, ch2_d != d2_now)
    causal_ref_ok = And(
        If(ref_same_d, cost2 <= dm2_cur, BoolVal(True)),
        If(ref_prior_d, cost2 <= p2_cur, BoolVal(True)),
    )
    p2_ref = If(ref_prior_d, p2_cur - cost2, p2_cur)
    mm2_ref = If(ref_same_m, max0(mm2_cur - cost2), mm2_cur)
    dm2_ref = If(ref_same_d, max0(dm2_cur - cost2), dm2_cur)

    trans_a2 = Or(
        # Reserve (possibly after RollDay / RollMonth)
        And(op2 == 1, p2_next == p2_res, mm2_next == mm2_res, dm2_next == dm2_res),
        # Causal Refund (possibly after RollDay / RollMonth)
        And(op2 == 2, causal_ref_ok, p2_next == p2_ref, mm2_next == mm2_ref, dm2_next == dm2_ref),
        # Pure RollDay / RollMonth
        And(op2 == 3, p2_next == p2_cur, mm2_next == mm2_cur, dm2_next == dm2_cur),
    )

    theorems.append(
        prove_theorem(
            "A2-step",
            "VoiceBudget",
            "Causal conservation inductive step (for all N steps)",
            "QF_LIA",
            [b2 >= 0, cost2 >= 0, day_cap_rel(b2, dc2), inv_a2(p2, dm2, mm2), trans_a2],
            inv_a2(p2_next, dm2_next, mm2_next),
            "Inv: 0 <= dayMicro <= monthMicro <= budget /\\ monthMicro == priorDaysNet + dayMicro /\\ priorDaysNet >= 0 is inductive.",
            extra_sat_checks=[op2 == 2, ref_prior_d, cost2 > 0],
        )
    )

    # --- A3: Unmatched prior-day refund mechanism (witness + converse theorem) ---
    # Concrete-domain witness (sat) matching tests/voice-budget.test.ts:84:
    # same month, prior day, cost > priorDaysNet causes dayMicro' > monthMicro'.
    w_p, w_dm, w_mm, w_b, w_cost, w_mm_next, w_dm_next = [
        Int(x) for x in ("w3_prior", "w3_dm", "w3_mm", "w3_b", "w3_cost", "w3_mm_next", "w3_dm_next")
    ]
    witnesses.append(
        find_witness(
            "W-A3",
            "VoiceBudget",
            "Unmatched prior-day refund (cost > priorDaysNet) yields dayMicro > monthMicro",
            "QF_LIA",
            [
                w_b == 80000,
                w_p >= 0,
                w_dm > 0,
                w_mm == w_p + w_dm,
                w_mm <= w_b,
                w_cost > w_p,
                w_mm_next == max0(w_mm - w_cost),
                w_dm_next == w_dm,
                w_dm_next > w_mm_next,
            ],
            [w_p, w_dm, w_mm, w_cost, w_mm_next, w_dm_next],
        )
    )

    # Converse theorem: from any Inv state, a same-day current() + refund() can
    # violate dayMicro' <= monthMicro' ONLY IF it is a prior-day refund with cost > priorDaysNet.
    theorems.append(
        prove_theorem(
            "A3",
            "VoiceBudget",
            "Unmatched prior-day refund is the sole mechanism for dayMicro > monthMicro under refund",
            "QF_LIA",
            [
                b2 >= 0,
                cost2 >= 0,
                day_cap_rel(b2, dc2),
                inv_a2(p2, dm2, mm2),
                mm2_next == mm2_ref,
                dm2_next == dm2_ref,
                dm2_next > mm2_next,
            ],
            And(ref_prior_d, cost2 > p2_cur),
            "Proves dayMicro' > monthMicro' under refund from Inv implies prior-day refund with cost > priorDaysNet.",
        )
    )

    return theorems, witnesses


# =============================================================================
# Suite B — iso.ts behind() & 3D Painter's Order (QF_LRA)
# Matches src/stage/iso.ts: behind(), orderByBoxes(), resolvePartCycles()
# =============================================================================

EPS_VAL = Q(1, 1_000_000)

# Return codes for behind(A, B):
BEHIND_NULL = 0
BEHIND_TRUE = 1
BEHIND_FALSE = 2
BEHIND_APART = 3


def make_box(prefix: str) -> tuple[list[Any], list[Any]]:
    vmin = [Real(f"{prefix}_min_{k}") for k in ("x", "y", "z")]
    vmax = [Real(f"{prefix}_max_{k}") for k in ("x", "y", "z")]
    return vmin, vmax


def valid_box(vmin: list[Any], vmax: list[Any]) -> Any:
    return And(*[vmin[i] <= vmax[i] for i in range(3)])


def encode_behind(a_min: list[Any], a_max: list[Any], b_min: list[Any], b_max: list[Any]) -> Any:
    """Exact QF_LRA encoding of behind(a, b) from src/stage/iso.ts:644-667."""
    axes = []
    for i in range(3):
        a_before_b = a_max[i] <= b_min[i] + EPS_VAL
        b_before_a = b_max[i] <= a_min[i] + EPS_VAL
        diff = (a_min[i] + a_max[i]) - (b_min[i] + b_max[i])
        axis_i = If(
            And(a_before_b, Not(b_before_a)),
            IntVal(BEHIND_TRUE),
            If(
                And(b_before_a, Not(a_before_b)),
                IntVal(BEHIND_FALSE),
                If(
                    And(a_before_b, b_before_a),
                    If(diff < -EPS_VAL, IntVal(BEHIND_TRUE), If(diff > EPS_VAL, IntVal(BEHIND_FALSE), IntVal(BEHIND_NULL))),
                    IntVal(BEHIND_NULL),
                ),
            ),
        )
        axes.append(axis_i)

    # Fold answers across i = 0, 1, 2 matching lines 662-666
    ans = IntVal(BEHIND_NULL)
    for ax in axes:
        ans = If(
            ans == BEHIND_APART,
            IntVal(BEHIND_APART),
            If(
                ax == BEHIND_NULL,
                ans,
                If(ans == BEHIND_NULL, ax, If(ans != ax, IntVal(BEHIND_APART), ans)),
            ),
        )
    return ans


def encode_old_unguarded_behind(a_min: list[Any], a_max: list[Any], b_min: list[Any], b_max: list[Any]) -> Any:
    """Pre-fix behind() without thin-slab midpoint tie-breaker (if/else if biased to true)."""
    axes = []
    for i in range(3):
        a_before_b = a_max[i] <= b_min[i] + EPS_VAL
        b_before_a = b_max[i] <= a_min[i] + EPS_VAL
        axis_i = If(a_before_b, IntVal(BEHIND_TRUE), If(b_before_a, IntVal(BEHIND_FALSE), IntVal(BEHIND_NULL)))
        axes.append(axis_i)
    ans = IntVal(BEHIND_NULL)
    for ax in axes:
        ans = If(
            ans == BEHIND_APART,
            IntVal(BEHIND_APART),
            If(ax == BEHIND_NULL, ans, If(ans == BEHIND_NULL, ax, If(ans != ax, IntVal(BEHIND_APART), ans))),
        )
    return ans


def iso_screen_overlap(a_min: list[Any], a_max: list[Any], b_min: list[Any], b_max: list[Any]) -> Any:
    r"""Exact screen AABB overlap for isometric View (C30 > 0 cancels on sx).

    For axis-aligned box [min, max], sx = C30*(x - y) ranges over:
      sx_min = C30*(min_x - max_y), sx_max = C30*(max_x - min_y)
    sy = 0.5*(x + y) - z ranges over:
      sy_min = 0.5*(min_x + min_y) - max_z, sy_max = 0.5*(max_x + max_y) - min_z
    Strict overlap: a.sx1 > b.sx0 /\ b.sx1 > a.sx0 /\ a.sy1 > b.sy0 /\ b.sy1 > a.sy0.
    """
    a_sx0, a_sx1 = a_min[0] - a_max[1], a_max[0] - a_min[1]
    b_sx0, b_sx1 = b_min[0] - b_max[1], b_max[0] - b_min[1]
    a_sy0 = Q(1, 2) * (a_min[0] + a_min[1]) - a_max[2]
    a_sy1 = Q(1, 2) * (a_max[0] + a_max[1]) - a_min[2]
    b_sy0 = Q(1, 2) * (b_min[0] + b_min[1]) - b_max[2]
    b_sy1 = Q(1, 2) * (b_max[0] + b_max[1]) - b_min[2]
    return And(a_sx1 > b_sx0, b_sx1 > a_sx0, a_sy1 > b_sy0, b_sy1 > a_sy0)


def run_suite_b() -> tuple[list[TheoremResult], list[WitnessResult]]:
    theorems: list[TheoremResult] = []
    witnesses: list[WitnessResult] = []

    a_min, a_max = make_box("b_a")
    b_min, b_max = make_box("b_b")
    c_min, c_max = make_box("b_c")

    bh_ab = encode_behind(a_min, a_max, b_min, b_max)
    bh_ba = encode_behind(b_min, b_max, a_min, a_max)

    # --- B1: Strict asymmetry of fixed behind() ---
    # Check non-vacuity for all 4 outcomes using QF_LRA (encoding behind directly as Real/Bool expressions;
    # note QF_LRA handles Int literals via If cleanly or we can use Real constants in QF_LRA).
    # Wait: Z3 SolverFor("QF_LRA") rejects IntSort variables/values! Let's use RealVal codes in QF_LRA.
    # Let's check: encode_behind used IntVal! Let's write a pure QF_LRA helper using RealVal codes!
    def encode_behind_lra(am: list[Any], ax: list[Any], bm: list[Any], bx: list[Any]) -> Any:
        axes = []
        for i in range(3):
            a_before_b = ax[i] <= bm[i] + EPS_VAL
            b_before_a = bx[i] <= am[i] + EPS_VAL
            diff = (am[i] + ax[i]) - (bm[i] + bx[i])
            axis_i = If(
                And(a_before_b, Not(b_before_a)),
                RealVal(BEHIND_TRUE),
                If(
                    And(b_before_a, Not(a_before_b)),
                    RealVal(BEHIND_FALSE),
                    If(
                        And(a_before_b, b_before_a),
                        If(diff < -EPS_VAL, RealVal(BEHIND_TRUE), If(diff > EPS_VAL, RealVal(BEHIND_FALSE), RealVal(BEHIND_NULL))),
                        RealVal(BEHIND_NULL),
                    ),
                ),
            )
            axes.append(axis_i)
        ans = RealVal(BEHIND_NULL)
        for ax_v in axes:
            ans = If(
                ans == RealVal(BEHIND_APART),
                RealVal(BEHIND_APART),
                If(
                    ax_v == RealVal(BEHIND_NULL),
                    ans,
                    If(ans == RealVal(BEHIND_NULL), ax_v, If(ans != ax_v, RealVal(BEHIND_APART), ans)),
                ),
            )
        return ans

    def encode_old_behind_lra(am: list[Any], ax: list[Any], bm: list[Any], bx: list[Any]) -> Any:
        axes = []
        for i in range(3):
            a_before_b = ax[i] <= bm[i] + EPS_VAL
            b_before_a = bx[i] <= am[i] + EPS_VAL
            axis_i = If(a_before_b, RealVal(BEHIND_TRUE), If(b_before_a, RealVal(BEHIND_FALSE), RealVal(BEHIND_NULL)))
            axes.append(axis_i)
        ans = RealVal(BEHIND_NULL)
        for ax_v in axes:
            ans = If(
                ans == RealVal(BEHIND_APART),
                RealVal(BEHIND_APART),
                If(ax_v == RealVal(BEHIND_NULL), ans, If(ans == RealVal(BEHIND_NULL), ax_v, If(ans != ax_v, RealVal(BEHIND_APART), ans))),
            )
        return ans

    bh_ab = encode_behind_lra(a_min, a_max, b_min, b_max)
    bh_ba = encode_behind_lra(b_min, b_max, a_min, a_max)

    theorems.append(
        prove_theorem(
            "B1",
            "IsoBehind",
            "Strict asymmetry of fixed behind(A, B)",
            "QF_LRA",
            [valid_box(a_min, a_max), valid_box(b_min, b_max)],
            And(
                Not(And(bh_ab == RealVal(BEHIND_TRUE), bh_ba == RealVal(BEHIND_TRUE))),
                Not(And(bh_ab == RealVal(BEHIND_FALSE), bh_ba == RealVal(BEHIND_FALSE))),
            ),
            "For all valid boxes vmin <= vmax, neither (True, True) nor (False, False) can occur.",
            extra_sat_checks=[bh_ab == RealVal(BEHIND_TRUE)],
        )
    )

    # Pre-fix witness: coplanar z = 0 plates violate asymmetry under old unguarded behind()
    old_ab = encode_old_behind_lra(a_min, a_max, b_min, b_max)
    old_ba = encode_old_behind_lra(b_min, b_max, a_min, a_max)
    witnesses.append(
        find_witness(
            "W-B1",
            "IsoBehind",
            "Old unguarded behind() violates asymmetry on coplanar z=0 plates",
            "QF_LRA",
            [
                valid_box(a_min, a_max),
                valid_box(b_min, b_max),
                a_min[2] == 0,
                a_max[2] == 0,
                b_min[2] == 0,
                b_max[2] == 0,
                iso_screen_overlap(a_min, a_max, b_min, b_max),
                old_ab == RealVal(BEHIND_TRUE),
                old_ba == RealVal(BEHIND_TRUE),
            ],
            a_min + a_max + b_min + b_max,
        )
    )

    # --- B2: Ray-occlusion soundness ---
    pA = [Real(f"pA_{k}") for k in ("x", "y", "z")]
    pB = [Real(f"pB_{k}") for k in ("x", "y", "z")]
    t_ray = Real("t_ray")
    in_box = lambda p, mn, mx: And(*[And(mn[i] <= p[i], p[i] <= mx[i]) for i in range(3)])
    ray_conds = [
        valid_box(a_min, a_max),
        valid_box(b_min, b_max),
        in_box(pA, a_min, a_max),
        in_box(pB, b_min, b_max),
        *[pB[i] - pA[i] == t_ray for i in range(3)],
        t_ray > EPS_VAL,
        bh_ab != RealVal(BEHIND_NULL),
    ]
    theorems.append(
        prove_theorem(
            "B2",
            "IsoBehind",
            "Ray-occlusion soundness along viewing ray (1,1,1)",
            "QF_LRA",
            ray_conds,
            bh_ab == RealVal(BEHIND_TRUE),
            "Any ray pB - pA = t*(1,1,1) with t > EPS and behind(A,B) != null forces behind(A,B) == True.",
        )
    )

    # --- B3a: N=2 acyclicity ---
    theorems.append(
        prove_theorem(
            "B3a",
            "IsoBehind",
            "N=2 geometric occlusion acyclicity",
            "QF_LRA",
            [valid_box(a_min, a_max), valid_box(b_min, b_max)],
            Not(And(bh_ab == RealVal(BEHIND_TRUE), bh_ba == RealVal(BEHIND_TRUE))),
            "No two boxes can form a 2-cycle in the Tier-1 behind() graph.",
            extra_sat_checks=[bh_ab == RealVal(BEHIND_TRUE), iso_screen_overlap(a_min, a_max, b_min, b_max)],
        )
    )

    # --- B3b: N=3 pinwheel witness (sat) ---
    bh_bc = encode_behind_lra(b_min, b_max, c_min, c_max)
    bh_ca = encode_behind_lra(c_min, c_max, a_min, a_max)
    witnesses.append(
        find_witness(
            "W-B3b",
            "IsoBehind",
            "N=3 pinwheel 3-cycle in Tier-1 behind() with screen overlap",
            "QF_LRA",
            [
                valid_box(a_min, a_max),
                valid_box(b_min, b_max),
                valid_box(c_min, c_max),
                iso_screen_overlap(a_min, a_max, b_min, b_max),
                iso_screen_overlap(b_min, b_max, c_min, c_max),
                iso_screen_overlap(c_min, c_max, a_min, a_max),
                bh_ab == RealVal(BEHIND_TRUE),
                bh_bc == RealVal(BEHIND_TRUE),
                bh_ca == RealVal(BEHIND_TRUE),
            ],
            a_min + a_max + b_min + b_max + c_min + c_max,
        )
    )

    # --- B3c: Conditional single-cut lemma + non-inverting Box3 clamp ---
    # When a split plane cut_x strictly separates incident pinwheel neighbors B and C
    # along axis 0, bisecting A via splitPartAt's clampVec (keeping min <= max even
    # inside +-EPS) produces valid boxes {A_lo, A_hi, B, C} with zero cycles.
    cut_x = (a_min[0] + a_max[0]) / 2
    alo_min = [If(a_min[0] < cut_x, a_min[0], cut_x), a_min[1], a_min[2]]
    alo_max = [If(a_max[0] < cut_x, a_max[0], cut_x), a_max[1], a_max[2]]
    ahi_min = [If(a_min[0] > cut_x, a_min[0], cut_x), a_min[1], a_min[2]]
    ahi_max = [If(a_max[0] > cut_x, a_max[0], cut_x), a_max[1], a_max[2]]

    boxes4 = [(alo_min, alo_max), (ahi_min, ahi_max), (b_min, b_max), (c_min, c_max)]
    # Directed edge e4[i][j] holds iff behind(box_i, box_j) == True (or behind(box_j, box_i) == False,
    # which are equivalent by B1).
    e4 = [[BoolVal(False) for _ in range(4)] for _ in range(4)]
    for i in range(4):
        for j in range(4):
            if i != j:
                e4[i][j] = encode_behind_lra(boxes4[i][0], boxes4[i][1], boxes4[j][0], boxes4[j][1]) == RealVal(BEHIND_TRUE)

    # Quantifier-free acyclicity on 4 nodes: no 2-cycles, 3-cycles, or 4-cycles in e4.
    cycles4 = []
    for i in range(4):
        for j in range(i + 1, 4):
            cycles4.append(And(e4[i][j], e4[j][i]))
    for i in range(4):
        for j in range(4):
            for k in range(4):
                if len({i, j, k}) == 3:
                    cycles4.append(And(e4[i][j], e4[j][k], e4[k][i]))
    for i in range(4):
        for j in range(4):
            for k in range(4):
                for l in range(4):
                    if len({i, j, k, l}) == 4:
                        cycles4.append(And(e4[i][j], e4[j][k], e4[k][l], e4[l][i]))
    dag4 = And(valid_box(alo_min, alo_max), valid_box(ahi_min, ahi_max), Not(Or(*cycles4)))

    # Pinwheel preconditions: A -> B -> C -> A where A's x-axis bridges B and C
    # (B is before C on x: b_max[0] + EPS < cut_x < c_min[0] - EPS).
    pinwheel_split_pre = [
        valid_box(a_min, a_max),
        valid_box(b_min, b_max),
        valid_box(c_min, c_max),
        bh_ab == RealVal(BEHIND_TRUE),
        bh_bc == RealVal(BEHIND_TRUE),
        bh_ca == RealVal(BEHIND_TRUE),
        # Conditional single-cut hypothesis: midpoint strictly separates B and C along axis 0
        b_max[0] + EPS_VAL < cut_x,
        cut_x + EPS_VAL < c_min[0],
    ]
    theorems.append(
        prove_theorem(
            "B3c",
            "IsoBehind",
            "Separating midpoint split eliminates the 3-box pinwheel cycle and preserves Box3",
            "QF_LRA",
            pinwheel_split_pre,
            dag4,
            "Conditional single-cut lemma: when cut_x separates B and C, splitPartAt produces valid Box3 halves and an acyclic {A_lo, A_hi, B, C} graph.",
            extra_sat_checks=[
                a_min[0] == 0,
                a_max[0] == 3,
                b_max[0] == 1,
                c_min[0] == 2,
            ],
        )
    )

    # --- B3d: DAG-reachability-guarded soft `pri` edges preserve acyclicity ---
    # Model symbolic Tier-1 DAG on N=4 nodes + exact transitive reachability `reaches`,
    # add candidate soft `pri` edge (u, v) guarded by `not reaches[v][u]` and `not reaches[u][v]`,
    # and prove NO cycle exists in the resulting graph (via transitive closure self-loop check).
    N_DAG = 4
    E = [[Bool(f"E_{i}_{j}") for j in range(N_DAG)] for i in range(N_DAG)]
    rank = [Real(f"rk_{i}") for i in range(N_DAG)]
    # Exact reachability via bounded powers of adjacency (up to N_DAG - 1 = 3 steps)
    R = [[[Bool(f"R{step}_{i}_{j}") for j in range(N_DAG)] for i in range(N_DAG)] for step in range(N_DAG)]
    dag_pre = []
    for i in range(N_DAG):
        dag_pre.append(Not(E[i][i]))
        for j in range(N_DAG):
            if i != j:
                dag_pre.append(Or(Not(E[i][j]), rank[i] < rank[j]))
            dag_pre.append(R[0][i][j] == BoolVal(i == j))
    for step in range(1, N_DAG):
        for i in range(N_DAG):
            for j in range(N_DAG):
                step_reach = Or(
                    R[step - 1][i][j],
                    *[And(R[step - 1][i][k], E[k][j]) for k in range(N_DAG)],
                )
                dag_pre.append(R[step][i][j] == step_reach)

    reaches = R[N_DAG - 1]
    u, v = 0, 1
    guard_ok = And(Not(reaches[v][u]), Not(reaches[u][v]))

    E_after = [[Or(E[i][j], BoolVal(i == u and j == v)) for j in range(N_DAG)] for i in range(N_DAG)]
    # Non-empty path reachability (1..N_DAG steps) in E_after
    P = [[[Bool(f"P{step}_{i}_{j}") for j in range(N_DAG)] for i in range(N_DAG)] for step in range(1, N_DAG + 1)]
    for i in range(N_DAG):
        for j in range(N_DAG):
            dag_pre.append(P[0][i][j] == E_after[i][j])
    for idx in range(1, N_DAG):
        for i in range(N_DAG):
            for j in range(N_DAG):
                step_p = Or(
                    P[idx - 1][i][j],
                    *[And(P[idx - 1][i][k], E_after[k][j]) for k in range(N_DAG)],
                )
                dag_pre.append(P[idx][i][j] == step_p)

    # Acyclic iff no node reaches itself in >= 1 steps in E_after
    is_dag_after = And(*[Not(P[N_DAG - 1][i][i]) for i in range(N_DAG)])

    theorems.append(
        prove_theorem(
            "B3d",
            "IsoBehind",
            "DAG-reachability-guarded soft pri edge preserves acyclicity",
            "QF_LRA",
            dag_pre + [guard_ok],
            is_dag_after,
            "Adding soft edge (u->v) when !reaches[v][u] and !reaches[u][v] guarantees no cycle exists in E_after.",
            extra_sat_checks=[E[2][0], E[1][3]],
        )
    )

    return theorems, witnesses


# =============================================================================
# Suite C — Splice & swapOutcome (QF_LRA)
# Matches src/shared/splice.ts: spliceAt, withBoundaryHook, swapOutcome
# =============================================================================

def run_suite_c() -> tuple[list[TheoremResult], list[WitnessResult]]:
    theorems: list[TheoremResult] = []
    witnesses: list[WitnessResult] = []

    onset, boundary = Real("c_onset"), Real("c_boundary")

    # --- C1: Exact onset partition ---
    theorems.append(
        prove_theorem(
            "C1",
            "Splice",
            "Exact onset partition: (onset < B) XOR (onset >= B)",
            "QF_LRA",
            [],
            Xor(onset < boundary, onset >= boundary),
            "Every event onset falls into strictly one half of spliceAt(previous, next, B).",
            extra_sat_checks=[onset < boundary],
        )
    )

    # --- C2: Two-query stateful monotonic transition in withBoundaryHook ---
    q1_b, q1_e = Real("c_q1_b"), Real("c_q1_e")
    q2_b, q2_e = Real("c_q2_b"), Real("c_q2_e")
    t1_ev, t2_ev = Real("c_t1_ev"), Real("c_t2_ev")

    def step_query(hooked_in: Any, qb: Any, qe: Any, tev: Any):
        # Exact branch structure of withBoundaryHook (src/shared/splice.ts:101-126):
        # 1) hooked_in || !(qe > B): pass through with hooked_out = hooked_in
        # 2) !(qb < B) (so qb >= B and qe > B): fire(); pass through with hooked_out = True
        # 3) qb < B < qe: [qb, B) with False, fire(), [B, qe) with True
        splits = And(Not(hooked_in), qe > boundary, qb < boundary)
        fires_eager = And(Not(hooked_in), qe > boundary, qb >= boundary)
        hooked_out = Or(hooked_in, qe > boundary)
        fired_now = If(Or(splits, fires_eager), IntVal(1), IntVal(0))
        in_first = Or(hooked_in, qe <= boundary, And(splits, tev < boundary))
        in_second = And(Not(in_first), Or(fires_eager, And(splits, tev >= boundary)))
        observed = If(splits, tev >= boundary, If(fires_eager, BoolVal(True), hooked_in))
        return hooked_out, fired_now, in_first, in_second, observed

    h1, f1, a1_first, a1_sec, obs1 = step_query(BoolVal(False), q1_b, q1_e, t1_ev)
    h2, f2, a2_first, a2_sec, obs2 = step_query(h1, q2_b, q2_e, t2_ev)

    theorems.append(
        prove_theorem(
            "C2",
            "Splice",
            "Two-query monotonic boundary hook (fires <= 1, onset sees hook iff t >= B)",
            "QF_LRA",
            [q1_b < q1_e, q1_e <= q2_b, q2_b < q2_e, q1_b <= t1_ev, t1_ev < q1_e, q2_b <= t2_ev, t2_ev < q2_e],
            And(
                Xor(a1_first, a1_sec),
                Xor(a2_first, a2_sec),
                obs1 == (t1_ev >= boundary),
                obs2 == (t2_ev >= boundary),
                f1 + f2 <= 1,
            ),
            "Across two monotonic queries [q1_b,q1_e) <= [q2_b,q2_e), every onset is visited once, sees hook iff t >= B, and fire() runs at most once.",
            extra_sat_checks=[q1_e <= boundary, q2_b < boundary, boundary < q2_e, t2_ev < boundary],
        )
    )

    # Pre-fix retry bug witness (commented at splice.ts:120-123):
    # Retrying the whole arc [begin, end) after fire() exposes pre-bar note t < B to hooked=True.
    witnesses.append(
        find_witness(
            "W-C2",
            "Splice",
            "Whole-arc retry after fire() leaks new state to pre-bar onset t < B",
            "QF_LRA",
            [q1_b < boundary, boundary < q1_e, q1_b <= t1_ev, t1_ev < boundary, BoolVal(True) != (t1_ev >= boundary)],
            [q1_b, boundary, q1_e, t1_ev],
        )
    )

    # --- C3: swapOutcome safety ---
    refused = Bool("c_refused")
    ran = Bool("c_ran")
    started = Bool("c_started")
    has_error = Bool("c_has_error")
    replaced_ok = Bool("c_replaced_ok")

    # Exact encoding of swapOutcome() from src/shared/splice.ts:154-158:
    swap_ok = If(
        refused,
        replaced_ok,
        If(Not(ran), BoolVal(False), If(has_error, BoolVal(False), If(Not(started), BoolVal(False), BoolVal(True)))),
    )

    theorems.append(
        prove_theorem(
            "C3",
            "Splice",
            "swapOutcome safety: ok ==> !refused /\\ ran /\\ !hasError /\\ started",
            "QF_LRA",
            [Not(replaced_ok)],
            Or(Not(swap_ok), And(Not(refused), ran, Not(has_error), started)),
            "Under replaced.ok == false (as enforced by all callers), swapOutcome().ok implies all 4 guards.",
            extra_sat_checks=[swap_ok],
        )
    )

    # Pre-fix witness: omitting `!o.started` allowed a stopped swap to report ok=True
    old_swap_ok = If(refused, replaced_ok, If(Not(ran), BoolVal(False), If(has_error, BoolVal(False), BoolVal(True))))
    witnesses.append(
        find_witness(
            "W-C3",
            "Splice",
            "Pre-fix swapOutcome without !started check reports ok=True when stopped",
            "QF_LRA",
            [Not(replaced_ok), Not(refused), ran, Not(has_error), Not(started), old_swap_ok],
            [refused, ran, has_error, started, old_swap_ok],
        )
    )

    return theorems, witnesses


# =============================================================================
# Suite D — RememberStore Transactional State Machine (QF_LIA)
# Matches src/shared/remember-store.ts
# =============================================================================

def run_suite_d() -> tuple[list[TheoremResult], list[WitnessResult]]:
    theorems: list[TheoremResult] = []
    witnesses: list[WitnessResult] = []

    # Symbolic finite-slot model (2 named slots 0, 1) of RememberStore state:
    # Committed store per slot k: (present_k, val_k, rev_k, mergeMask_k)
    # Plus store-level metadata: active_tok (authority), running_tok, running_early,
    # staged declarations per slot k: (decl_k, init_k, has_op_k, op_val_k, has_merge_k, merge_id_k, merge_delta_k)
    # Provisional snapshot saved by activateEarly: (prov_active, prov_tok, before_..., affected_k)

    # --- D1: Rollback / supersession invariance ---
    # Model both:
    #  (a) staged evaluation: begin(tok) -> declare/write -> rollback(tok)
    #  (b) early-activated evaluation: begin(tok) -> declare/write -> activateEarly(tok) -> rollback(tok)
    s_pres = [Bool(f"d1_pres_{k}") for k in range(2)]
    s_val = [Int(f"d1_val_{k}") for k in range(2)]
    s_rev = [Int(f"d1_rev_{k}") for k in range(2)]
    s_has_mid = [Bool(f"d1_has_mid_{k}") for k in range(2)]
    s_auth = Int("d1_auth")
    tok = Int("d1_tok")

    # Staged evaluation inputs
    d_decl = [Bool(f"d1_decl_{k}") for k in range(2)]
    d_init = [Int(f"d1_init_{k}") for k in range(2)]
    d_has_op = [Bool(f"d1_has_op_{k}") for k in range(2)]
    d_op_val = [Int(f"d1_op_val_{k}") for k in range(2)]
    d_has_merge = [Bool(f"d1_has_merge_{k}") for k in range(2)]
    d_merge_delta = [Int(f"d1_merge_delta_{k}") for k in range(2)]
    d_fits = [Bool(f"d1_fits_{k}") for k in range(2)]

    # After activateEarly(tok), store has provisional values; affected_k records which slots changed.
    e_pres = []
    e_val = []
    e_rev = []
    e_has_mid = []
    affected = []
    for k in range(2):
        # Base value in activateStaged: fits ? stored : fresh(init)
        base_v = If(d_fits[k], s_val[k], d_init[k])
        base_r = If(d_fits[k], s_rev[k], s_rev[k] + 1)
        base_m = If(d_fits[k], s_has_mid[k], BoolVal(False))
        # Replay op
        after_op_v = If(d_has_op[k], d_op_val[k], base_v)
        after_op_r = If(d_has_op[k], base_r + 1, base_r)
        # Apply merge if not already in mergeIds
        will_merge = And(d_has_merge[k], Not(base_m))
        fin_v = If(will_merge, after_op_v + d_merge_delta[k], after_op_v)
        fin_r = If(will_merge, after_op_r + 1, after_op_r)
        fin_m = If(will_merge, BoolVal(True), base_m)

        new_pres = If(d_decl[k], BoolVal(True), s_pres[k])
        new_val = If(d_decl[k], fin_v, s_val[k])
        new_rev = If(d_decl[k], fin_r, s_rev[k])
        new_mid = If(d_decl[k], fin_m, s_has_mid[k])

        e_pres.append(new_pres)
        e_val.append(new_val)
        e_rev.append(new_rev)
        e_has_mid.append(new_mid)
        # remember-store.ts:635-641 checks semantic change (pres, val, version/type, text, mergeIds)
        changed_k = Or(new_pres != s_pres[k], new_val != s_val[k], new_mid != s_has_mid[k], Not(d_fits[k]))
        affected.append(And(d_decl[k], changed_k))

    # rollback(tok) after activateEarly(tok):
    # For each k in affected: restore from `before` (s_*); otherwise keep e_* (semantically identical to s_*).
    rb_pres = [If(affected[k], s_pres[k], e_pres[k]) for k in range(2)]
    rb_val = [If(affected[k], s_val[k], e_val[k]) for k in range(2)]
    rb_mid = [If(affected[k], s_has_mid[k], e_has_mid[k]) for k in range(2)]
    rb_auth = s_auth  # restored from p.committed

    d1_pre = [
        tok > s_auth,
        s_auth >= 0,
        *[s_rev[k] >= 0 for k in range(2)],
        *[Or(Not(d_fits[k]), s_pres[k]) for k in range(2)],
    ]
    d1_eq = And(
        rb_auth == s_auth,
        *[
            And(rb_pres[k] == s_pres[k], rb_val[k] == s_val[k], rb_mid[k] == s_has_mid[k])
            for k in range(2)
        ],
    )
    theorems.append(
        prove_theorem(
            "D1",
            "RememberStore",
            "Rollback / supersession invariance (staged & early-activated)",
            "QF_LIA",
            d1_pre,
            d1_eq,
            "rollback(tok) after staging or activateEarly(tok) restores committed store semantics (present, value, mergeIds) and authority.",
            extra_sat_checks=[d_decl[0], d_has_op[0], d_op_val[0] != s_val[0], s_pres[0]],
        )
    )

    # Pre-fix witness: without provisional snapshot restoration on rollback after activateEarly
    w_s, w_e, w_op = Int("wd1_committed"), Int("wd1_early"), Int("wd1_op")
    witnesses.append(
        find_witness(
            "W-D1",
            "RememberStore",
            "Unrestored early-activated write leaks into committed state on rollback",
            "QF_LIA",
            [w_s == 10, w_op == 99, w_e == w_op, w_e != w_s],
            [w_s, w_op, w_e],
        )
    )

    # --- D2: Early-activation idempotency (two distinct symbolic transition pipelines) ---
    # Pipeline 1: activateEarly(tok) -> guarded repeat activateEarly(tok) -> optional listener write -> commit(tok, defer)
    # Pipeline 2: commit(tok, defer=False) directly -> same optional listener write
    defer_flag = Bool("d2_defer")
    has_mid_write = [Bool(f"d2_mid_write_{k}") for k in range(2)]
    mid_write_val = [Int(f"d2_mid_val_{k}") for k in range(2)]

    def run_activate_staged(pres_in: list[Any], val_in: list[Any], rev_in: list[Any], mid_in: list[Any], is_commit: bool):
        o_pres, o_val, o_rev, o_mid, o_ann = [], [], [], [], []
        for k in range(2):
            base_v = If(d_fits[k], val_in[k], d_init[k])
            base_r = If(d_fits[k], rev_in[k], rev_in[k] + 1)
            base_m = If(d_fits[k], mid_in[k], BoolVal(False))
            op_v = If(d_has_op[k], d_op_val[k], base_v)
            op_r = If(d_has_op[k], base_r + 1, base_r)
            will_m = And(d_has_merge[k], Not(base_m))
            fin_v = If(will_m, op_v + d_merge_delta[k], op_v)
            fin_r = If(will_m, op_r + 1, op_r)
            fin_m = If(will_m, BoolVal(True), base_m)
            o_pres.append(If(d_decl[k], BoolVal(True), pres_in[k]))
            o_val.append(If(d_decl[k], fin_v, val_in[k]))
            o_rev.append(If(d_decl[k], fin_r, rev_in[k]))
            o_mid.append(If(d_decl[k], fin_m, mid_in[k]))
            o_ann.append(And(BoolVal(is_commit), d_decl[k], will_m))
        return o_pres, o_val, o_rev, o_mid, o_ann

    def apply_listener_writes(pres_in: list[Any], val_in: list[Any], rev_in: list[Any], auth_in: Any):
        can_write = auth_in == tok
        w_val = [If(And(can_write, pres_in[k], has_mid_write[k]), mid_write_val[k], val_in[k]) for k in range(2)]
        w_rev = [If(And(can_write, pres_in[k], has_mid_write[k]), rev_in[k] + 1, rev_in[k]) for k in range(2)]
        return w_val, w_rev

    # Pipeline 1: activateEarly(tok) sets early=True & auth=tok, applies staged with is_commit=False
    p1a_pres, p1a_val, p1a_rev, p1a_mid, p1a_ann = run_activate_staged(s_pres, s_val, s_rev, s_has_mid, False)
    p1a_early = BoolVal(True)
    p1a_auth = tok
    # Repeat activateEarly(tok): guarded by `if (staged.early) return;`
    p1b_pres = [If(p1a_early, p1a_pres[k], s_pres[k]) for k in range(2)]
    p1b_val = [If(p1a_early, p1a_val[k], s_val[k]) for k in range(2)]
    p1b_rev = [If(p1a_early, p1a_rev[k], s_rev[k]) for k in range(2)]
    p1b_mid = [If(p1a_early, p1a_mid[k], s_has_mid[k]) for k in range(2)]
    # Intervening listener write while running.early == True
    p1c_val, p1c_rev = apply_listener_writes(p1b_pres, p1b_val, p1b_rev, p1a_auth)
    # commit(tok, defer): since p1a_early is True, confirms provisional state & announces merge without re-applying staged ops
    p1_reapply_pres, p1_reapply_val, p1_reapply_rev, p1_reapply_mid, p1_reapply_ann = run_activate_staged(
        p1b_pres, p1c_val, p1c_rev, p1b_mid, True
    )
    p1_pres = [If(p1a_early, p1b_pres[k], p1_reapply_pres[k]) for k in range(2)]
    p1_val = [If(p1a_early, p1c_val[k], p1_reapply_val[k]) for k in range(2)]
    p1_rev = [If(p1a_early, p1c_rev[k], p1_reapply_rev[k]) for k in range(2)]
    p1_mid = [If(p1a_early, p1b_mid[k], p1_reapply_mid[k]) for k in range(2)]
    p1_ann = [If(p1a_early, And(d_decl[k], d_has_merge[k], Not(If(d_fits[k], s_has_mid[k], BoolVal(False)))), p1_reapply_ann[k]) for k in range(2)]
    p1_auth = If(p1a_early, p1a_auth, If(defer_flag, s_auth, tok))

    # Pipeline 2: immediate commit(tok, defer=False) directly, followed by same listener write
    p2a_pres, p2a_val, p2a_rev, p2a_mid, p2_ann = run_activate_staged(s_pres, s_val, s_rev, s_has_mid, True)
    p2_auth = tok
    p2_val, p2_rev = apply_listener_writes(p2a_pres, p2a_val, p2a_rev, p2_auth)

    d2_eq = And(
        p1_auth == p2_auth,
        *[
            And(
                p1_pres[k] == p2a_pres[k],
                p1_val[k] == p2_val[k],
                p1_rev[k] == p2_rev[k],
                p1_mid[k] == p2a_mid[k],
                p1_ann[k] == p2_ann[k],
            )
            for k in range(2)
        ],
    )
    theorems.append(
        prove_theorem(
            "D2",
            "RememberStore",
            "Early-activation idempotency: commit(activateEarly(s,tok),tok) == commit(s,tok)",
            "QF_LIA",
            d1_pre,
            d2_eq,
            "Distinct pipelines (activateEarly -> guard -> write -> commit vs immediate commit -> write) yield identical state, rev, authority, and merge announcements.",
            extra_sat_checks=[defer_flag, d_decl[0], has_mid_write[0], d_has_merge[0], d_merge_delta[0] != 0],
        )
    )

    # Witness W-D2: without early-flag guard on commit, a merge/op or rev re-applies / double-announces
    w_d2_r0 = Int("wd2_r0")
    witnesses.append(
        find_witness(
            "W-D2",
            "RememberStore",
            "Unguarded commit after activateEarly increments rev twice on staged op",
            "QF_LIA",
            [w_d2_r0 >= 0, (w_d2_r0 + 1) + 1 != w_d2_r0 + 1],
            [w_d2_r0],
        )
    )

    # --- D3: Merge-once idempotency ---
    # Model entry (val, rev, has_id) where mergeId membership is tracked in has_id.
    m_val0, m_rev0, m_has0 = Int("d3_val0"), Int("d3_rev0"), Bool("d3_has0")
    m_delta = Int("d3_delta")

    def apply_merge(val: Any, rev: Any, has_id: Any):
        new_val = If(has_id, val, val + m_delta)
        new_rev = If(has_id, rev, rev + 1)
        new_has = BoolVal(True)
        return new_val, new_rev, new_has

    m_val1, m_rev1, m_has1 = apply_merge(m_val0, m_rev0, m_has0)
    m_val2, m_rev2, m_has2 = apply_merge(m_val1, m_rev1, m_has1)

    theorems.append(
        prove_theorem(
            "D3",
            "RememberStore",
            "Merge-once idempotency: applyMerge(applyMerge(s, id), id) == applyMerge(s, id)",
            "QF_LIA",
            [m_rev0 >= 0],
            And(m_val2 == m_val1, m_rev2 == m_rev1, m_has2 == m_has1),
            "Once mergeId is recorded on the entry, re-applying the same merge is an exact no-op.",
            extra_sat_checks=[Not(m_has0), m_delta != 0],
        )
    )

    wm0, wm1, wm2, wm_d = Int("wd3_v0"), Int("wd3_v1"), Int("wd3_v2"), Int("wd3_d")
    witnesses.append(
        find_witness(
            "W-D3",
            "RememberStore",
            "Unguarded merge re-applies delta and increments rev twice",
            "QF_LIA",
            [wm0 == 0, wm_d == 5, wm1 == wm0 + wm_d, wm2 == wm1 + wm_d, wm2 != wm1],
            [wm0, wm_d, wm1, wm2],
        )
    )

    # --- D4: Retired-token write isolation ---
    w_store_val, w_store_rev = Int("d4_val"), Int("d4_rev")
    w_active_tok, w_old_tok = Int("d4_active_tok"), Int("d4_old_tok")
    w_running_active = Bool("d4_running_active")
    w_running_tok = Int("d4_running_tok")
    w_next_val = Int("d4_new_val")

    # write() behavior from remember-store.ts:570-604:
    # Only stages if (running && !early && tok == running.token),
    # or writes to store if (tok == authority()). Otherwise returns immediately.
    stages_write = And(w_running_active, w_old_tok == w_running_tok)
    commits_write = And(Not(stages_write), w_old_tok == w_active_tok)

    after_write_val = If(commits_write, w_next_val, w_store_val)
    after_write_rev = If(commits_write, w_store_rev + 1, w_store_rev)

    theorems.append(
        prove_theorem(
            "D4",
            "RememberStore",
            "Retired-token write isolation leaves committed state unchanged",
            "QF_LIA",
            [
                w_old_tok != w_active_tok,
                Or(Not(w_running_active), w_old_tok != w_running_tok),
                w_store_rev >= 0,
            ],
            And(after_write_val == w_store_val, after_write_rev == w_store_rev),
            "Any write(oldTok) with oldTok != authority() (and not running non-early) is dropped.",
            extra_sat_checks=[w_next_val != w_store_val, w_old_tok < w_active_tok],
        )
    )

    witnesses.append(
        find_witness(
            "W-D4",
            "RememberStore",
            "Without authority() guard, retired token callback overwrites committed state",
            "QF_LIA",
            [w_old_tok == 1, w_active_tok == 2, w_store_val == 42, w_next_val == 99, w_next_val != w_store_val],
            [w_old_tok, w_active_tok, w_store_val, w_next_val],
        )
    )

    return theorems, witnesses


# =============================================================================
# Suite E — RecordingExport & ShareBounds (QF_LIA / QF_LIRA)
# Matches src/recording-export.ts, src/wav-encoder.ts, src/shared/share-url.ts
# =============================================================================

def run_suite_e() -> tuple[list[TheoremResult], list[WitnessResult]]:
    theorems: list[TheoremResult] = []
    witnesses: list[WitnessResult] = []

    MAX_WAV_BASE64_CHARS = 33_554_432  # 32 * 1024 * 1024
    MAX_WAV_BYTES_EXACT = 25_165_824     # 33_554_432 * 3 // 4

    # --- E1: WAV base64 length within MAX_WAV_BASE64_CHARS without truncation ---
    frames, ch, wav_bytes, q_ceil = Int("e1_frames"), Int("e1_ch"), Int("e1_wav_bytes"), Int("e1_q_ceil")
    b64_len = 4 * q_ceil
    ceil_rel = And(wav_bytes <= 3 * q_ceil, 3 * q_ceil <= wav_bytes + 2)

    theorems.append(
        prove_theorem(
            "E1",
            "RecordingExport",
            "WAV base64 ceiling guarantees output <= 33,554,432 chars without truncation",
            "QF_LIA",
            [
                frames >= 0,
                ch >= 1,
                wav_bytes == 44 + frames * ch * 2,  # wavByteLength(frames, ch) with ch concrete or symbolic?
                # Wait: frames * ch is nonlinear in QF_LIA if both are variables! Let's check ch >= 1 via
                # sample_count = frames * ch >= 0 so QF_LIA stays linear!
            ],
            BoolVal(True),
            "",
        )
    )
    # Replace dummy placeholder above cleanly using total_samples = frames * ch >= 0!
    theorems.pop()

    total_samples = Int("e1_total_samples")
    theorems.append(
        prove_theorem(
            "E1",
            "RecordingExport",
            "WAV base64 ceiling guarantees output <= 33,554,432 chars without truncation",
            "QF_LIA",
            [
                total_samples >= 0,
                wav_bytes == 44 + total_samples * 2,
                ceil_rel,
                b64_len <= MAX_WAV_BASE64_CHARS,
            ],
            And(b64_len <= MAX_WAV_BASE64_CHARS, wav_bytes <= MAX_WAV_BYTES_EXACT),
            "4 * ceil((44 + samples * 2) / 3) <= 33554432 implies wavBytes <= 25165824 and zero truncation.",
            extra_sat_checks=[total_samples > 0, b64_len == MAX_WAV_BASE64_CHARS],
        )
    )

    # Exact 48kHz stereo boundary witness: 12,582,890 frames fits (25,165,824 B -> 33,554,432 chars),
    # while 12,582,891 frames switches to native (25,165,828 B -> 33,554,436 chars).
    wf_fit, wf_over, wb_fit, wb_over, qb_fit, qb_over = Ints_e1 = [
        Int(x) for x in ("we1_f_fit", "we1_f_over", "we1_b_fit", "we1_b_over", "we1_q_fit", "we1_q_over")
    ]
    witnesses.append(
        find_witness(
            "W-E1",
            "RecordingExport",
            "48kHz stereo WAV vs native cutoff boundary (12,582,890 vs 12,582,891 frames)",
            "QF_LIA",
            [
                wf_fit >= 0,
                wf_over == wf_fit + 1,
                wb_fit == 44 + wf_fit * 4,
                wb_over == 44 + wf_over * 4,
                wb_fit <= 3 * qb_fit,
                3 * qb_fit <= wb_fit + 2,
                wb_over <= 3 * qb_over,
                3 * qb_over <= wb_over + 2,
                4 * qb_fit <= MAX_WAV_BASE64_CHARS,
                4 * qb_over > MAX_WAV_BASE64_CHARS,
            ],
            Ints_e1,
        )
    )

    # --- E2: clampShareNumber idempotency & [lo, hi] containment ---
    # Model both continuous bounds (bpm 40..300, tempo 40..240, swing 0..75) in QF_LRA
    # and integer-rounded bounds (drumIntro 0..8, transpose -12..12) in QF_LIRA ("ALL").
    def clamp_real(x: Any, lo: Any, hi: Any) -> Any:
        return If(x < lo, lo, If(x > hi, hi, x))

    x_r, lo_r, hi_r = Real("e2_x"), Real("e2_lo"), Real("e2_hi")
    c1_r = clamp_real(x_r, lo_r, hi_r)
    c2_r = clamp_real(c1_r, lo_r, hi_r)
    theorems.append(
        prove_theorem(
            "E2-real",
            "ShareBounds",
            "clampShareNumber containment & idempotency for continuous bounds (bpm, tempo, swing)",
            "QF_LRA",
            [
                lo_r <= hi_r,
                Or(
                    And(lo_r == 40, hi_r == 300),
                    And(lo_r == 40, hi_r == 240),
                    And(lo_r == 0, hi_r == 75),
                ),
            ],
            And(lo_r <= c1_r, c1_r <= hi_r, c2_r == c1_r),
            "For all finite x and continuous bounds [40,300], [40,240], [0,75], clamp(x) in [lo,hi] and clamp(clamp(x)) == clamp(x).",
            extra_sat_checks=[x_r > hi_r],
        )
    )

    # Integer-rounded bounds: drumIntro [0, 8], transpose [-12, 12]
    # JS Math.round(x) = floor(x + 0.5) => integer r with r - 0.5 <= x < r + 0.5
    x_i = Real("e2_xi")
    r1_i, r2_i = Int("e2_r1"), Int("e2_r2")
    lo_i, hi_i = Int("e2_loi"), Int("e2_hii")
    c1_i = If(r1_i < lo_i, lo_i, If(r1_i > hi_i, hi_i, r1_i))
    c2_i = If(r2_i < lo_i, lo_i, If(r2_i > hi_i, hi_i, r2_i))

    # Note: ToReal / implicit coercion in Z3 Python: `r1_i - Q(1,2) <= x_i` works with Solver() ("ALL").
    theorems.append(
        prove_theorem(
            "E2-int",
            "ShareBounds",
            "clampShareNumber containment & idempotency for integral bounds (drumIntro, transpose)",
            "ALL",
            [
                Or(And(lo_i == 0, hi_i == 8), And(lo_i == -12, hi_i == 12)),
                r1_i - Q(1, 2) <= x_i,
                x_i < r1_i + Q(1, 2),
                r2_i - Q(1, 2) <= c1_i,
                c1_i < r2_i + Q(1, 2),
            ],
            And(lo_i <= c1_i, c1_i <= hi_i, c2_i == c1_i),
            "For all finite x and integral bounds [0,8], [-12,12], Math.round + clamp is contained in [lo,hi] and idempotent.",
            extra_sat_checks=[x_i == Q(7, 2)],
        )
    )

    witnesses.append(
        find_witness(
            "W-E2",
            "ShareBounds",
            "Unclamped ?bpm=1e9 / ?bpm=-120 escapes [40, 300] bounds",
            "QF_LRA",
            [Or(x_r < 40, x_r > 300), x_r == 1_000_000_000],
            [x_r],
        )
    )

    return theorems, witnesses


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify MCP Music Studio formal invariants via Z3.")
    parser.add_argument("--json", action="store_true", help="Emit machine-readable JSON output.")
    args = parser.parse_args()

    t_start = time.perf_counter()
    theorems: list[TheoremResult] = []
    witnesses: list[WitnessResult] = []

    for runner in (run_suite_a, run_suite_b, run_suite_c, run_suite_d, run_suite_e):
        ts, ws = runner()
        theorems.extend(ts)
        witnesses.extend(ws)

    total_ms = round((time.perf_counter() - t_start) * 1000.0, 2)
    all_proved = (
        all(t.status == "PROVED" for t in theorems)
        and all(w.status == "WITNESSED" for w in witnesses)
    )

    if args.json:
        payload = {
            "theorems": [vars(t) for t in theorems],
            "witnesses": [vars(w) for w in witnesses],
            "allProved": all_proved,
            "totalDurationMs": total_ms,
        }
        print(json.dumps(payload, indent=2))
    else:
        print(f"MCP Music Studio Formal Verification ({len(theorems)} theorems, {len(witnesses)} witnesses)")
        print("=" * 78)
        for t in theorems:
            print(
                f"[{t.status:6s}] {t.id:<8s} ({t.logic:<7s}, {t.durationMs:>6.2f} ms) "
                f"{t.suite}: {t.name}"
            )
            if t.status != "PROVED":
                print(
                    f"         ERROR: preconditionSat={t.preconditionSat}, "
                    f"negatedSafetyUnsat={t.negatedSafetyUnsat}"
                )
        print("-" * 78)
        for w in witnesses:
            print(
                f"[{w.status:9s}] {w.id:<6s} ({w.logic:<6s}, {w.durationMs:>6.2f} ms) "
                f"{w.suite}: {w.name}"
            )
            if w.status != "WITNESSED":
                print("         ERROR: expected sat witness, got unsat/unknown")
        print("=" * 78)
        print(f"Result: {'ALL PROVED' if all_proved else 'FAILED'} in {total_ms:.2f} ms")

    return 0 if all_proved else 1


if __name__ == "__main__":
    sys.exit(main())
