fix

- Design's short-lived body stores (an STL export, a TestLab Run's body, a check of an edit) are counted while open (`BodyCache.ofItsOwn`, `fissionTest.ownStores`), and the monkey's "no kernel body leaks" check waits for them before it counts: an STL export still making its file was read as a leak (bug-reports #23). New monkey self-test, BodyCache unit tests.

public: none
