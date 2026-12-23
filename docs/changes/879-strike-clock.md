## The two strike tests no longer wait in real time (#879)

The browser tests for the guided demo's story and for a port strike on the lanes map waited about a minute for the
simulator to spread the news. They now move the page's clock on, and take about a third to a half of the time.
