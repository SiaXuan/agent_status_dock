// Draws the app icon: one pet on a macOS-style rounded tile. scripts/make-icon.mjs saves the canvas.
// Query: ?kind=fe&color=0&mood=happy&at=2.4 (species key, palette index, mood, frame time in seconds).
(function () {
  "use strict";
  const q = new URLSearchParams(location.search);
  const kind = q.get("kind") || "fe";
  const color = Number(q.get("color") || 0);
  const mood = q.get("mood") || "happy";
  const at = Number(q.get("at") || 2.4);

  const cv = document.getElementById("c");
  const ctx = cv.getContext("2d");
  const N = cv.width;
  // macOS icon grid: an 824px tile centered on the 1024px canvas.
  const TILE = 824, OFF = (N - TILE) / 2, RADIUS = 185;
  // The pet is laid out in a small logical space and scaled up, like the overlay does on a Retina screen.
  const L = 150, pr = N / L;

  const inst = Pets.makeCreature(Pets.makeSpecies(kind, color, "icon"), false);
  inst.t0 = 0;
  inst.x = L / 2;
  inst.gy = L * 0.74;
  const parts = new Pets.Particles();

  function tile() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, N, N);
    ctx.save();
    ctx.shadowColor = "rgba(0, 0, 0, .28)";
    ctx.shadowBlur = 28;
    ctx.shadowOffsetY = 12;
    ctx.beginPath();
    ctx.roundRect(OFF, OFF, TILE, TILE, RADIUS);
    const g = ctx.createLinearGradient(0, OFF, 0, OFF + TILE);
    g.addColorStop(0, "#FFFDF7");
    g.addColorStop(1, "#F3E6CF");
    ctx.fillStyle = g;
    ctx.fill();
    ctx.restore();
  }

  // Step through the frames up to `at` so springs and eased poses settle the way they do live.
  const dt = 1 / 60;
  for (let T = 0; T <= at; T += dt) {
    tile();
    ctx.setTransform(pr, 0, 0, pr, 0, 0);
    Pets.renderCreature(ctx, inst, T, dt, { st: "idle", bubble: "idle", stT: T, sid: "icon", cursor: null, pr, parts, mood, noBubbles: true, noTag: true });
  }
  document.title = "done";
})();
