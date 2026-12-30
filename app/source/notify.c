#include "notify.h"

#include <mbedtls/sha256.h>
#include <stdio.h>
#include <string.h>

#include "log.h"
#include "net.h"
#include "store.h"

#define TASK_ID "news"
#define EXTDATA_ID 0xFE040 /* the title's unique ID, as in cia.rsf; BOSS keeps its files there */
#define BOSS_QUOTA 0x20000
#define SMDH_SIZE 0x36C0

/* Tried on an Old 3DS, 2026-12-30. A task runs one interval after it is registered, never
 * before; the Worker keeps the notifications themselves to one a day. */
#define INTERVAL_S (6 * 3600)
#define RUN_COUNT 10000 /* years; 0 does not run at all */
#define PRIORITY 0x7D

#define NO_SUCH_TASK ((Result)0xC8A0F833) /* from bossDeleteTask */

#define BADGE_DATA 1 /* NsDataId of the part addressed to the app: worker/src/boss.ts */

#define HASH_HEX 65
#define OFF "off"

/* STORE_NOTIFY holds OFF or the hash the task was registered with. */
static void read_setting(char out[HASH_HEX])
{
    out[0] = 0;
    FILE *f = fopen(STORE_NOTIFY, "r");
    if (!f)
        return;
    if (fgets(out, HASH_HEX, f))
        out[strcspn(out, "\r\n")] = 0;
    fclose(f);
}

static bool write_setting(const char *text)
{
    FILE *f = fopen(STORE_NOTIFY, "w");
    if (!f)
        return false;
    bool ok = fputs(text, f) >= 0;
    return fclose(f) == 0 && ok;
}

/* SHA-256 of the base file's bytes, as the Worker counts it. False when there is no base. */
static bool base_hash(char out[HASH_HEX])
{
    FILE *f = fopen(STORE_DB, "rb");
    if (!f)
        return false;
    u8 buf[1024], digest[32];
    size_t got;
    mbedtls_sha256_context sha;
    mbedtls_sha256_init(&sha);
    mbedtls_sha256_starts_ret(&sha, 0);
    while ((got = fread(buf, 1, sizeof(buf), f)) > 0)
        mbedtls_sha256_update_ret(&sha, buf, got);
    mbedtls_sha256_finish_ret(&sha, digest);
    mbedtls_sha256_free(&sha);
    bool ok = !ferror(f);
    fclose(f);
    for (int i = 0; i < 32; i++)
        snprintf(out + i * 2, 3, "%02x", digest[i]);
    return ok;
}

/* This app's own icon and names, from its ExeFS: the system shows them for the extdata. */
static Result own_smdh(u8 *smdh)
{
    struct {
        u32 type;
        char name[8];
    } file = {2, "icon"};
    FS_Path archive = {PATH_EMPTY, 1, ""}, path = {PATH_BINARY, sizeof(file), &file};
    Handle h;
    Result res = FSUSER_OpenFileDirectly(&h, ARCHIVE_ROMFS, archive, path, FS_OPEN_READ, 0);
    if (R_FAILED(res))
        return res;
    u32 got = 0;
    res = FSFILE_Read(h, &got, 0, smdh, SMDH_SIZE);
    FSFILE_Close(h);
    svcCloseHandle(h);
    return res;
}

static const FS_ExtSaveDataInfo EXTDATA = {.mediaType = MEDIATYPE_SD, .saveId = EXTDATA_ID};

static bool extdata_exists(void)
{
    u64 total, free_blocks;
    u32 block;
    return R_SUCCEEDED(FSUSER_GetExtDataBlockSize(&total, &free_blocks, &block, EXTDATA));
}

/* Without extdata RegisterTask fails with 0xC8A0F842. */
static Result create_extdata(void)
{
    static u8 smdh[SMDH_SIZE];
    Result res = own_smdh(smdh);
    return R_FAILED(res) ? res : FSUSER_CreateExtSaveData(EXTDATA, 10, 10, U64_MAX, SMDH_SIZE, smdh);
}

/* BOSS:StartTask, missing from libctru: puts a task on its schedule. bossStartTaskImmediate
 * is no substitute, it runs the task only once. */
static Result start_task(const char *id)
{
    u32 *cmd = getThreadCommandBuffer();
    u32 size = strlen(id) + 1;
    cmd[0] = IPC_MakeHeader(0x1C, 1, 2);
    cmd[1] = size;
    cmd[2] = IPC_Desc_Buffer(size, IPC_BUFFER_R);
    cmd[3] = (u32)id;
    Result res = svcSendSyncRequest(bossGetSessionHandle());
    return R_FAILED(res) ? res : (Result)cmd[1];
}

/* bossGetTaskState cannot tell whether a task is there: it succeeds for a deleted one too. */
static Result delete_task(void)
{
    Result res = bossDeleteTask(TASK_ID, 0);
    return res == NO_SUCH_TASK ? 0 : res;
}

static Result register_task(const char *hash)
{
    static bossContext ctx;
    char url[sizeof(NEWS_URL) + HASH_HEX];
    snprintf(url, sizeof(url), "%s%s", NEWS_URL, hash);

    Result res = bossSetStorageInfo(EXTDATA_ID, BOSS_QUOTA, MEDIATYPE_SD);
    if (R_FAILED(res))
        return res;
    delete_task();
    bossSetupContextDefault(&ctx, INTERVAL_S, url);
    ctx.property[0] = PRIORITY;
    ctx.property[4] = RUN_COUNT;
    if (R_FAILED(res = bossSendContextConfig(&ctx)) || R_FAILED(res = bossRegisterTask(TASK_ID, 0, 0)))
        return res;
    return start_task(TASK_ID);
}

/* Puts out the dot on the app's icon by taking what came for the app. The task is left alone:
 * registering it anew would also do, but restarts its interval and repeats the last news. */
static void clear_badge(void)
{
    if (R_FAILED(bossInit(0, true)))
        return;
    if (R_SUCCEEDED(bossSetStorageInfo(EXTDATA_ID, BOSS_QUOTA, MEDIATYPE_SD)))
        bossDeleteNsData(BADGE_DATA); /* fails when nothing has come, which is fine */
    bossExit();
}

static void failed(Notify *n, Result res)
{
    n->state = NOTIFY_FAILED;
    n->result = res;
    log_add(LOG_ERROR, 0, "Сповіщення не налаштовано: 0x%08lX", res);
}

void notify_sync(Notify *n)
{
    char setting[HASH_HEX], hash[HASH_HEX];
    n->result = 0;
    /* No extdata: nothing has ever come, and this console has no task either, whatever the card
     * says (a card from another console, a formatted console). */
    bool ready = extdata_exists();
    if (ready)
        clear_badge();
    read_setting(setting);
    if (!strcmp(setting, OFF)) {
        n->state = NOTIFY_OFF;
        return;
    }
    if (!base_hash(hash)) {
        n->state = NOTIFY_NO_BASE;
        return;
    }

    if (ready && !strcmp(setting, hash)) {
        n->state = NOTIFY_ON;
        return;
    }
    remove(STORE_NOTIFY); /* cut off half-way, or failing, it is all done again next time */
    Result res = ready ? 0 : create_extdata();
    if (R_SUCCEEDED(res) && R_SUCCEEDED(res = bossInit(0, true))) {
        res = register_task(hash);
        bossExit();
    }
    if (R_FAILED(res)) {
        failed(n, res);
        return;
    }
    n->state = NOTIFY_ON;
    write_setting(hash); /* if it fails, the task is only registered anew next time */
    log_add(LOG_INFO, 0, "Сповіщення про нові коди налаштовано");
}

void notify_set(Notify *n, bool on)
{
    if (on) {
        remove(STORE_NOTIFY);
        notify_sync(n);
        return;
    }
    Result res = bossInit(0, true);
    if (R_SUCCEEDED(res)) {
        res = delete_task();
        bossExit();
    }
    if (R_FAILED(res)) {
        failed(n, res);
        return;
    }
    if (!write_setting(OFF))
        log_add(LOG_ERROR, 0, "Вимкнення сповіщень не записано на SD: після перезапуску вони повернуться");
    n->state = NOTIFY_OFF;
    n->result = 0;
    log_add(LOG_INFO, 0, "Сповіщення про нові коди вимкнено");
}
