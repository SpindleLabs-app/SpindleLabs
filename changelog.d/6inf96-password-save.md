fix

- Save password in the preview password dialog was always refused by the account service: the database's own rules refused part of the save. Fixed in a new database change; a new test checks every database function for the same mistake.

public:
- Choosing the preview password saves again.
