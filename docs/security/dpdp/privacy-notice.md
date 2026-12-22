**DRAFT for review by a qualified lawyer. Not legal advice and not in force.**

# Privacy notice for client portal users and drivers (template)

**How to use this template.** Under the DPDP Act 2023 the notice comes from the **Data Fiduciary**: the logistics
company that uses 4PL OS (the Customer), not the provider of 4PL OS. The Customer fills in the brackets and shows this
notice where people give their data: the client portal sign-in page and the driver's proof of delivery page. The
notice must be clear and in plain language, and the Customer must be able to offer it in English and in any language
listed in the Eighth Schedule to the Constitution that the person prefers. Notes in *italics* are for the Customer and
the lawyer, not for publication.

---

## Who we are

[Customer legal name] ("we") arranges and manages transport for our clients. We use a logistics system called 4PL OS,
provided by [Provider legal name], which processes your data on our behalf and only on our instructions.

Contact for privacy questions and complaints: [name or role, email, phone, address].

## Part 1 – If you use our client portal

**What we collect and why**

| Data | Why |
|---|---|
| Your name and work email address | To create your portal account, send you sign-in links and show you only your company's shipments |
| When you sign in | To keep the portal secure |
| Quote requests and your answers to our quotes | To price and book shipments you ask for |
| Tracking links you create | So the person you share a link with can follow one shipment |

**Where it comes from.** Your company asked us to give you access, or you gave it to us.

**What you see.** Your company's shipments, our approved updates, and the quotes we send you. You do not see our
costs or other clients' data.

## Part 2 – If you deliver or receive goods using our delivery link

**What we collect and why**

| Data | Why | Do you have to give it? |
|---|---|---|
| A photo of the delivered goods | Proof of delivery for the shipment | Needed to record the delivery |
| The name of the person receiving, and their signature | Proof of who received the goods | Needed to record the delivery |
| The time of capture on the phone, and when our system received it | Proof of when the delivery happened | Collected automatically |
| The phone's location at delivery | Extra proof of where the delivery happened | **Only if you tap "Add my location"**. You can deliver without it |
| The driver's phone number and vehicle number (when a carrier accepts a load through our link) | To coordinate pickup and delivery | Needed by the carrier to accept the load |

The photo is resized on your phone before it is sent, which removes the camera's own location data.

*Note for the lawyer: confirm which items rely on consent (the optional location clearly does) and which rely on a
legitimate use allowed by the Act, such as a purpose for which the person voluntarily gave the data. Where consent is
the basis, the page must ask for it with a clear action and record it.*

## Part 3 – For everyone

**Who we share it with.** Only the services that run 4PL OS for us: [Supabase] (database and sign-in, data stored in
[India – to confirm]), [Cloudflare] (hosting), and [Anthropic] (an AI assistant that helps our staff read documents and
plan shipments, which may process data outside India, [outside India – to confirm against the provider's terms]). We share delivery status
(not your photo, signature, name or location) with the client whose shipment it is. We do not sell your data.

**How long we keep it.** [Portal accounts: until your company asks us to remove you, then 30 days. Delivery photos,
signatures and names: [2] years after delivery. Driver phone numbers: [90] days after delivery. Location: [same as the
photo].] We may keep records longer where the law requires.

**How we protect it.** Access is limited to our staff who need it; your company's users see only your company's data;
links expire; data is encrypted in transit and stored with providers that encrypt it at rest.

**Your rights.** You can ask us to:

- tell you what personal data of yours we hold and how we use it, and who we have shared it with;
- correct, complete or update it;
- erase it, where we no longer need it or you withdraw consent;
- withdraw consent you gave (for example, for location) at any time, as easily as you gave it. Withdrawing does not
  affect what was done before;
- nominate someone to act for you if you die or cannot act;
- hear your complaint. We will reply within [a period the Rules allow – lawyer to confirm].

To use these rights, contact [privacy contact]. If you are not satisfied with our answer, you may complain to the Data
Protection Board of India.

**Changes.** We will update this notice when our use of your data changes, and tell you of important changes.

Last updated: [date].

---

## Implementation gaps (for the owner, not for publication)

- `pod.html` and `tender.html` do not yet show a notice or record consent; the location step is already optional
  (`server/pod/`). Add a short notice with a link to this page before the delivery and acceptance steps.
- The client portal sign-in (`src/ui/SignIn.tsx`, `src/ui/ClientPortal.tsx`) does not yet link to a notice.
- No feature yet lets a customer erase one person's data (see `docs/security/policies/data-retention.md`).
- Translations: decide which languages drivers need first.
