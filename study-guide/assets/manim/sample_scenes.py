"""Sample study-guide scenes in the shared style: a state machine and a block diagram.

The sample pack's figures come from here (a synthetic traffic-light controller). Copy a scene as
the starting point for a real one. From this folder:

  uv run --project <manim env> manim render -qh -s sample_scenes.py SampleFSM        # still (dark)
  STUDY_THEME=light uv run ... manim render -qh -s sample_scenes.py SampleFSM        # still (_light)
  uv run ... manim render -qm sample_scenes.py SampleFSM                             # animation

SampleFSM shows the still-plus-animation pattern: the scene builds the whole diagram, then walks
one example path. Rendered with -s, the last frame is the still, so every state and edge must be
visible at the end.
"""
from manim import (DOWN, LEFT, RIGHT, UP, Create, FadeIn, Indicate, Scene, VGroup, Write, np)

from study_style import (BLUE, FG, MUTED, RED, YELLOW, GREEN, block, caption, curved, link, state, text)


class SampleFSM(Scene):
    def construct(self):
        title = text("Traffic light controller: one state per light phase", 30).to_edge(UP, buff=0.45)
        names = ["NS_GREEN", "NS_YELLOW", "ALL_RED_1", "EW_GREEN", "EW_YELLOW", "ALL_RED_2"]
        colors = [GREEN, YELLOW, RED, GREEN, YELLOW, RED]
        times = ["8 s", "3 s", "1 s", "8 s", "3 s", "1 s"]
        radius = 2.35
        states = VGroup()
        for i, (n, c) in enumerate(zip(names, colors)):
            ang = np.pi / 2 - i * 2 * np.pi / 6
            s = state(n, color=c, radius=0.78, size=20).move_to([radius * 1.45 * np.cos(ang), 2.05 * np.sin(ang) - 0.25, 0])
            states.add(s)
        edges = VGroup()
        labels = VGroup()
        for i in range(6):
            a, b = states[i], states[(i + 1) % 6]
            e = curved(a.get_center(), b.get_center(), angle=-0.35)
            e.put_start_and_end_on(*_edge_points(a, b))
            edges.add(e)
            mid = (a.get_center() + b.get_center()) / 2
            out = mid / (np.linalg.norm(mid[:2]) + 1e-6)
            labels.add(text(f"after {times[i]}", 18, MUTED).move_to(mid + out * 0.55))
        reset = caption("reset enters NS_GREEN; a pedestrian request shortens the green to 3 s", 22)
        reset.to_edge(DOWN, buff=0.35)
        self.add(title)
        self.play(FadeIn(states, lag_ratio=0.1), run_time=1.2)
        self.play(Create(edges, lag_ratio=0.1), FadeIn(labels), run_time=1.2)
        self.play(Write(reset), run_time=0.8)
        for i in range(6):
            self.play(Indicate(states[i], color=BLUE, scale_factor=1.08), run_time=0.45)
        self.wait(0.5)


def _edge_points(a, b):
    ca, cb = a.get_center(), b.get_center()
    d = (cb - ca) / np.linalg.norm(cb - ca)
    r = a[0].width / 2 + 0.06
    return ca + d * r, cb - d * r


class SampleBlocks(Scene):
    def construct(self):
        title = text("From a button press to the lights", 30).to_edge(UP, buff=0.45)
        btn = block("Button", "async input", width=2.4, height=1.2)
        sync = block("2FF sync", "two flip-flops", width=2.4, height=1.2, color=BLUE)
        fsm = block("Light FSM", "6 states", width=2.6, height=1.2, color=RED)
        out = block("Lights", "6 outputs", width=2.4, height=1.2)
        row = VGroup(btn, sync, fsm, out).arrange(RIGHT, buff=0.9).shift(UP * 0.4)
        tick = block("Tick counter", "1 Hz enable", width=2.6, height=1.1).next_to(fsm, DOWN, buff=1.1)
        arrows = VGroup(link(btn.get_right(), sync.get_left()), link(sync.get_right(), fsm.get_left()),
                        link(fsm.get_right(), out.get_left()), link(tick.get_top(), fsm.get_bottom()))
        clk = caption("all registers on the 100 MHz board clock; the FSM moves only on the 1 Hz tick", 22)
        clk.to_edge(DOWN, buff=0.4)
        self.add(title, row, tick, arrows, clk)


__all__ = ["SampleFSM", "SampleBlocks", "LEFT", "FG"]
