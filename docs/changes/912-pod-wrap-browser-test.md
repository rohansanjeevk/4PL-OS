## Browser test checks the POD lesson wrap renders (#912)

The road lesson "Proof of delivery from the driver" already had a browser test that completes it, but nothing
checked its wrap text. The test now also checks the completion panel shows the damage-suggestion sentences added
in #897: Claude's suggestion only pre-fills the note, and only a person pressing "Damage seen" or "No damage"
decides. Test only; no lesson, tour or UI change.
