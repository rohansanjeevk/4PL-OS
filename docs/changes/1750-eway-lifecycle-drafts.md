## Practice e-way bill extension, vehicle-update and cancel drafts (#1750)

The sandbox-only practice GST payload builders now also draft an e-way bill validity extension, a vehicle update and a cancellation for review, bound to one simulated road leg carrying that bill. They fail closed on unsupported fields, missing reasons or remarks, loose vehicle formats and invalid or ambiguous times. Ordinary generate and e-invoice drafts are unchanged; nothing is filed, no provider is contacted and no event is written.
