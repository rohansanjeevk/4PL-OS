## Sim & data keeps its columns apart beside an open shipment drawer (#1170)

Sim & data lays itself out by the width it has, not the window's. With the shipment drawer open at 1440 px the list of
sections folds into a drop-down and every section takes one column, so no field or Save button in "Rules and limits" is
covered. The two halves of "Rules and limits" now sit side by side only where both edit tables fit, which also uncovers
two proof-of-delivery fields that were hidden at 1440 px with the drawer closed. In a narrower pane the wide tables
scroll inside their own section.
