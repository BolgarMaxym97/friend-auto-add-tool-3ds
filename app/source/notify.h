/*
 * "New codes in the base" in the HOME Menu's Notifications, with the app closed: a SpotPass
 * (BOSS) task that asks our Worker (worker/) a few times a day. The address holds the SHA-256
 * of this console's base, so the answer names the codes it lacks, or nothing.
 *
 * The task lives in the system, not in the app: it outlasts a reboot and even deleting the
 * app, so only NOTIFY_OFF stops it.
 */
#ifndef NOTIFY_H
#define NOTIFY_H

#include <3ds.h>
#include <stdbool.h>

typedef enum {
    NOTIFY_NO_BASE, /* nothing to compare with until the first base download */
    NOTIFY_ON,
    NOTIFY_OFF,     /* turned off by the user */
    NOTIFY_FAILED,  /* `result` says why; nothing else in the app depends on it */
} NotifyState;

typedef struct {
    NotifyState state;
    Result result;
} Notify;

/* Puts out the dot on the app's icon and makes the task match the base on the card, unless the user turned notifications off. A task
 * that already does is left alone. */
void notify_sync(Notify *n);
/* The user's switch; remembered on the card. */
void notify_set(Notify *n, bool on);

#endif
