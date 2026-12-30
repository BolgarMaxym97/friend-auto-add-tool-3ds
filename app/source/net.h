/*
 * Downloading the code base over HTTPS: libcurl with mbedTLS, the peer checked against the
 * CA bundle in the RomFS (the author's build turned verification off).
 */
#ifndef NET_H
#define NET_H

#include <stdbool.h>
#include <stddef.h>

#define DB_URL "https://raw.githubusercontent.com/BolgarMaxym97/friend-auto-add-tool-3ds/main/db/friend_code.txt"
/* Where the console asks for news (notify.h): plain HTTP, the system's SpotPass has no TLS that
 * GitHub or a modern certificate would do. Registered tasks keep the address: do not move it. */
#define NEWS_URL "http://friend-auto-add.bolgar-maxym.workers.dev/v1/news/"
#define CA_BUNDLE "romfs:/cacert.pem"

bool net_init(void);
void net_exit(void);
/* Fetches `url` into `buf` (at most `cap` bytes; a larger answer fails). `err` gets a short
 * reason on failure. */
bool net_get(const char *url, char *buf, size_t cap, size_t *len, char *err, size_t err_cap);

#endif
