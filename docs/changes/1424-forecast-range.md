## A forecast always sits inside its own range (#1424)

Analytics, Forecasts could print a forecast outside the range beside it, such as “62.9% (69.2% to 100%)”. The range comes
from past errors, and a measure that has improved for weeks has errors on one side only. The range now always reaches the
forecast itself. Targets reads the same forecast, so a target can no longer be called likely to be met while the forecast
is short of it.

Where the range was widened, a line beside the forecast says why: “Past forecasts of this measure were all too low, so
expect more than this.”
