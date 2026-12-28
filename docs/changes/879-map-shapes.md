## The keyboard goes back to the list when an exception closes by itself (#879)

- Exceptions: when the exception being read was resolved, by a person or by itself, its panel closed and the keyboard was
  left on nothing. It now goes to the selected row of the list.
- The map shape tests wait for what they check instead of a fixed time. The phone run checks two looks, the computer run
  all five, since the colours do not depend on the width.
