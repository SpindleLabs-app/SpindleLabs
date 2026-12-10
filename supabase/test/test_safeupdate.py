"""Every DELETE and UPDATE in the database's functions has a WHERE, as Supabase requires of anything reached through
its data API.

Supabase loads the pg-safeupdate module for requests from the app (its data API), which refuses a DELETE or UPDATE with
no WHERE at all, even one run inside a function: "DELETE requires a WHERE clause". The app then only hears a refusal.
Ben, 2026-12-10: Save password said "The sign-in service didn't accept that sign-in" because set_preview_password emptied
the wrong-tries table with a bare `delete from public.preview_password_tries;`. A plain PostgreSQL, like the one these
tests run on, doesn't load that module, so this reads every function as the migrations leave it (the last definition
wins) and lists any statement that would be refused. `where true` is enough for the module.
Run: python3 -m unittest discover -s supabase/test
"""

import os
import re
import unittest

from test_database import HERE, MIGRATIONS, Cluster


def _strip(body):
    """`body` without comments and string literals, so a WHERE in a comment or text never counts (nor a DELETE)."""
    body = re.sub(r"/\*.*?\*/", " ", body, flags=re.S)
    body = re.sub(r"--[^\n]*", " ", body)
    body = re.sub(r"\$(\w*)\$.*?\$\1\$", " '' ", body, flags=re.S)  # a dollar-quoted text inside the body
    return re.sub(r"'(?:[^']|'')*'", "''", body)


def bare_writes(body):
    """The DELETE and UPDATE statements in a function body that have no WHERE (each as written, squeezed onto a line)."""
    found = []
    for statement in _strip(body).split(";"):
        s = " ".join(statement.split()).lower()
        # The statement's own DELETE or UPDATE: at its start, or after a CTE's closing bracket. An upsert's `do update
        # set` is part of an INSERT and is not checked by the module.
        for m in re.finditer(r"(?:^|\)\s*|\bthen\s+|\belse\s+|\bloop\s+|\bbegin\s+)(delete\s+from\b|update\s+[\w.\"]+\s+(?:as\s+\w+\s+)?set\b)", s):
            if not re.search(r"\bwhere\b", s[m.start(1):]):
                found.append(s[m.start(1):][:120])
    return found


class TheChecker(unittest.TestCase):
    """The reader itself, on hand-written bodies (each line's answer worked out by reading the SQL)."""

    def test_a_bare_delete_and_update_are_found(self):
        self.assertEqual(bare_writes("begin delete from public.t; return 'off'; end"), ["delete from public.t"])
        self.assertEqual(bare_writes("begin update public.t set a = 1; end"), ["update public.t set a = 1"])
        # Inside an if: still a statement of its own.
        self.assertEqual(bare_writes("begin if x then delete from public.t; end if; end"), ["delete from public.t"])

    def test_one_with_a_where_is_fine(self):
        self.assertEqual(bare_writes("begin delete from public.t where true; end"), [])
        self.assertEqual(bare_writes("begin update public.t set a = 1\n  where id = me; end"), [])
        self.assertEqual(bare_writes("begin delete from public.t where user_id = me; delete from public.u where true; end"), [])

    def test_upserts_comments_and_text_are_not_statements(self):
        self.assertEqual(bare_writes("begin insert into public.t (id) values (true) on conflict (id) do update set hash = excluded.hash; end"), [])
        self.assertEqual(bare_writes("begin -- delete from public.t;\n return 'delete from public.t;'; end"), [])
        self.assertEqual(bare_writes("begin /* update public.t set a = 1; */ return 1; end"), [])

    def test_a_where_in_a_comment_or_text_does_not_count(self):
        self.assertEqual(bare_writes("begin delete from public.t; -- where\n end"), ["delete from public.t"])
        self.assertEqual(bare_writes("begin update public.t set a = 'where'; end"), ["update public.t set a = ''"])


class Functions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pg = Cluster()
        cls.pg.psql("drop database if exists accounts; create database accounts;", db="postgres")
        for path in [os.path.join(HERE, "auth_stub.sql"), *MIGRATIONS]:
            with open(path, encoding="utf-8") as f:
                ok, out = cls.pg.psql(f.read())
            assert ok, f"{os.path.basename(path)} failed to load: {out}"

    @classmethod
    def tearDownClass(cls):
        cls.pg.stop()

    def bodies(self):
        # Each function in public as the migrations leave it, its body text read back from the database. A record
        # separator that no SQL here holds keeps bodies of many lines apart.
        ok, out = self.pg.psql("select string_agg(p.proname || chr(31) || p.prosrc, chr(30) order by p.proname) from pg_proc p "
                               "where p.pronamespace = 'public'::regnamespace and p.prolang in (select oid from pg_language where lanname in ('sql', 'plpgsql'));")
        self.assertTrue(ok, out)
        return dict(part.split(chr(31), 1) for part in out.split(chr(30)) if part)

    def test_the_functions_are_read(self):
        # The reader must see the functions at all, or it would pass on nothing: these are known to exist.
        names = self.bodies()
        for name in ["set_preview_password", "enter_preview_password", "set_friends", "preview_access"]:
            self.assertIn(name, names)

    def test_no_function_writes_without_a_where(self):
        bad = {name: found for name, body in self.bodies().items() if (found := bare_writes(body))}
        self.assertEqual(bad, {}, "Supabase's data API refuses these (DELETE/UPDATE requires a WHERE clause); add `where true` or a real condition")


if __name__ == "__main__":
    unittest.main()
