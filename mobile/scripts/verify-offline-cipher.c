// Native smoke test for Expo's vendored SQLCipher, built with the iOS pod's flags.
#include "sqlite3.h"
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static void run(sqlite3 *db, const char *sql) {
  if (exsqlite3_exec(db, sql, NULL, NULL, NULL) != SQLITE_OK) {
    fprintf(stderr, "SQLCipher error: %s\n", exsqlite3_errmsg(db));
    exit(1);
  }
}

int main(void) {
  char path[] = "/tmp/pearl-test-XXXXXX";
  int fd = mkstemp(path);
  if (fd < 0) return 1;
  close(fd);
  sqlite3 *db = NULL;
  const char *key = "PRAGMA key=\"x'0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef'\";";
  if (exsqlite3_open(path, &db)) return 2;
  run(db, "PRAGMA cipher_version");
  run(db, key);
  run(db, "PRAGMA journal_mode=WAL; CREATE VIRTUAL TABLE search USING fts5(body);"
          "INSERT INTO search(body) VALUES('personal records');");
  exsqlite3_close(db);
  if (exsqlite3_open(path, &db)) return 3;
  if (exsqlite3_exec(db, "SELECT * FROM search", NULL, NULL, NULL) == SQLITE_OK) return 4;
  exsqlite3_close(db);
  if (exsqlite3_open(path, &db)) return 5;
  run(db, key);
  exsqlite3_stmt *stmt = NULL;
  if (exsqlite3_prepare_v2(db, "SELECT body FROM search WHERE search MATCH 'pers*'", -1, &stmt, NULL)) return 6;
  if (exsqlite3_step(stmt) != SQLITE_ROW ||
      strcmp((const char *)exsqlite3_column_text(stmt, 0), "personal records")) return 7;
  exsqlite3_finalize(stmt);
  exsqlite3_close(db);
  unlink(path);
  puts("PASS: unkeyed read refused; keyed offline reopen and FTS5 succeeded.");
  return 0;
}
