# ADR 0039: Kaleva is a model, and every drum machine is made in code

Accepted 2027-01-02 in [#227](https://github.com/aeontune/aeontune/issues/227). After Tuoni ([ADR 0038](0038-tuoni-is-a-model.md)) the owner asked for the same with the TR-909, without a trial kit in the studio: the new Kaleva replaces the old one at once, and a page plays the two beside each other. Nobody has listened to the model yet.

Decision:

- **The model takes the ID `tr-909`**, with the eleven sounds and the loudness that the recordings had. Songs with Kaleva play it from now on.
- **Kick, snare, clap, rim and toms follow the circuits of the machine.** Their numbers were fitted to the recordings by `npm run fit -- kaleva`.
- **Hats, crash and ride are metal of our own.** In the machine these four are recordings, so there is no circuit to model. They are a crowd of partials and noise whose color, level and share of hiss were fitted. They are not copies of the recordings of the machine and will differ most from them.
- **The recordings stay until the comparison is over**, for the page `/app/kaleva-compare/`, the fit and the tests only. The studio does not load them. What goes then: `client/spike/`, `kaleva-compare/` and `client/samples/909/`. Their measurements stay as numbers, as those of Tuoni did.

Rejected:

- **Recordings for the four metal sounds and a model for the rest.** It is the way back if the ear does not accept them.

Consequences:

- No drum machine downloads anything.
- The model costs the page computing time. The comparison runs of its speed come after the listening.
