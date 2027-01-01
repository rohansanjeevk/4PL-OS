## The slowest map tests draw a smaller picture (#879)

- `moreshapes` (every look, on a computer) and `markshapes` (live flows by status) use a 1120 by 720 window, which still has
  the computer's layout, and search their pictures without making an array for every pixel. The checks are the same.
