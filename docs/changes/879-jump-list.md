## Sim and data: the section list marks the right section (#879)

A section chosen while its content was still loading was marked as the one after it, and stayed so until the page was
scrolled. The list now looks again when a section changes height. This was also why `jumplist` needed a second try on GitHub.
