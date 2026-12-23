## Prospect audit: credit amounts written with a trailing Cr (#1341)

A credit note amount written `12,000 Cr` in a prospect invoice file was refused, so the credit never offset the original invoice. It now reads as -12000, and `12,000 Dr` as 12000; other trailing text is still refused with its row.
