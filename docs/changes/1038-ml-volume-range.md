## ML bench: a volume range that holds, and a steadier method (#1038, part of #935)

The likely range of a volume forecast is now as wide as past misses say it should be, using only the misses known at
each date, and is given in whole shipments. On 136 practice series over four books it holds 82% of past weeks for the
plain average (76% before) and 84% for the trained model (83% before, with a range a fifth wider), against 80% intended. The
plain average is used unless another way was clearly closer, so a watch no longer switches method on a tiny
difference. Tests: `mlvolumetest`.
A site whose volume jumps still falls outside its range more often until the jump is part of its history; the past
check says so.
