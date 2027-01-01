## CI keeps the evidence of a second try (#879)

When a browser test failed and then passed on its second try, GitHub threw away the picture and the page's state from the
first one. They are now kept for 14 days as `playwright-report-<part>`, as for a failed part.
