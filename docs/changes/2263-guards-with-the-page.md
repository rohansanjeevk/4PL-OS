## Saving never waits for a file (#2263)

- The two checks made on every save, the Live price and the dispute credit, come with the page again. They had been loading at the moment of the save, so a dropped connection could stop it. They add about 4 KB to the first screen.
- The checks that only some saves need, such as a counter-offer's, still load on demand. If one cannot load, the save is refused in plain words and nothing is written.
