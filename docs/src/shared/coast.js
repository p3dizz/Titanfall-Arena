// Only complete shoreline slabs can give way. Spawn points and objectives stay on bedrock.
export function createCoast(sim) {
  const tiles = new Set([...sim.entities.values()].filter(e => e.kind === 'terrain' && e.style === 'shore'));
  function slam(point, strength) {
    if (!sim.settings.destruction || strength < .5) return;
    let closest, distance = Infinity;
    for (const tile of tiles) {
      if (tile.meta.collapseAt) continue;
      const dx = Math.max(0, Math.abs(point[0] - tile.p[0]) - tile.size[0] / 2);
      const dz = Math.max(0, Math.abs(point[2] - tile.p[2]) - tile.size[2] / 2);
      const d = dx * dx + dz * dz;
      if (d < distance) { closest = tile; distance = d; }
    }
    if (closest) closest.meta.collapseAt = sim.time + 1.25;
  }
  function update() {
    for (const tile of tiles) {
      if (!tile.meta.collapseAt) continue;
      if (!sim.settings.destruction) { delete tile.meta.collapseAt; continue; }
      if (sim.time < tile.meta.collapseAt) continue;
      tiles.delete(tile);
      tile.breakable = true;
      sim.breakProp(tile, { point: [tile.p[0], 0, tile.p[2]], impulse: [0, -25, 0] });
    }
  }
  return { slam, update };
}
