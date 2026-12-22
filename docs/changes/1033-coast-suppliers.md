## Coastlines on the control room's flat map, and suppliers in the risk cascade (#1033)

- **Control room:** where 3D does not start, the flat map now draws the land outline the app already ships (Natural
  Earth 1:110m) under the grid, lanes and dots. The delivery flow map's sketch uses the same drawing code.
- **Risk cascade** (Network → Risk & resilience): a supplier linked to a site under Network → Supplier risk can be the
  node lost. It shows the suppliers between it and the tier 1 site, the order lines due to be handed over before it is
  back, the sites that receive them and the client. Survival comes only from stock cover on record, with its range in
  the list of order lines. Where cover is not recorded the node is grey and says so; the assumed cover is never used.
