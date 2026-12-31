## Learned-ETA replay anchors on the planned delivery (#1738)

Part of #1447. The learned arrival model's training and check examples were replayed 72h and 24h before each shipment's actual delivery — moments nobody knew then, and not the leads a live prediction stands at (it picks its lead from the planned hours left). Examples now stand at the same leads before the planned delivery, as #1727 did for the older OS replay and #1735 for conformal calibration; shipments with no usable planned delivery give no examples. Features, target, training, check and may-replace rules are unchanged.
