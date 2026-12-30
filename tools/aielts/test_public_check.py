import unittest

from public_check import findings, local_path


class PublicCheckTest(unittest.TestCase):
    def test_local_paths(self):
        for name in ("frontend/.env.local", "data/model", "backup.db-wal", "keys/token.dpapi",
                     "frontend/test-results/trace.zip", ".qa-local/preview.png", ".env"):
            self.assertTrue(local_path(name), name)
        for name in (".env.example", "internal/media/file.go", "internal/store/secret.go"):
            self.assertFalse(local_path(name), name)

    def test_content_checks(self):
        for value in (b"sk-" + b"Z" * 36, b"-----BEGIN " + b"PRIVATE KEY-----",
                      b"/home/" + b"user/cache", b"C:\\" + b"Users\\user\\docs", b"SQLite format 3\0"):
            self.assertTrue(list(findings("source.txt", value)))
        self.assertFalse(list(findings("source.txt", b"CHANGE_ME")))
        self.assertFalse(list(findings("client.ts", b"/api/v1/admin/users/5/delete")))
        self.assertEqual(list(findings("source.txt", b"PreviousApp", [b"previousapp"])), ["retired identifier"])


if __name__ == "__main__":
    unittest.main()
