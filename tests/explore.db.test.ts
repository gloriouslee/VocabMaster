import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { TEST_USERS, asUser, createTestDatabase } from './fixtures';

/*
 * Runs the real SQL migrations on an in-process Postgres (PGlite) with stand-ins for
 * Supabase's auth schema and roles, then exercises sharing, subscribing, syncing and the
 * row level security rules as different users.
 */

describe('Explore migration (real Postgres)', () => {
  it('enforces sharing, subscription and security rules', async () => {
    const db = await createTestDatabase();
    const { a: A, b: B, c: C } = TEST_USERS;
    const as = asUser(db);

    const fails = async (user: string, sql: string, params: unknown[], pattern: RegExp) => {
      await assert.rejects(() => as(user, sql, params), pattern);
    };

    // --- Author A builds a folder tree with words ---
    const [folder] = await as(A, `insert into public.folders (user_id, name) values ('${A}', 'Environment') returning id`);
    const [sub] = await as(A, `insert into public.folders (user_id, name, parent_id) values ('${A}', 'Energy', '${folder.id}') returning id`);
    const words = ['mitigate', 'sustainable', 'emission', 'renewable', 'biodiversity'];
    for (const [i, w] of words.entries()) {
      await as(A, `insert into public.vocabularies (user_id, folder_id, word, meaning, example, notes, collocations, word_family, synonyms) values ('${A}', $1, $2, $3, $4, $5, $6, $7, $8)`,
        [i < 4 ? folder.id : sub.id, w, 'meaning of ' + w, 'Example with ' + w, 'note on ' + w, [w + ' risk'], [w + 'd'], ['alt ' + w]]);
    }
    // A duplicate (different case) and progress that must never be shared.
    await as(A, `insert into public.vocabularies (user_id, folder_id, word, meaning, status, repetitions, ease_factor) values ('${A}', $1, 'Mitigate', 'dup', 'mastered', 9, 1.5)`, [folder.id]);

    // --- Publishing rules ---
    await fails(A, `select public.publish_collection($1, 'Env words', '', 'All levels', '{}', 'public', 'Alice', null)`, ['00000000-0000-0000-0000-000000000099'], /Folder not found/);
    await fails(B, `select public.publish_collection($1, 'Env words', '', 'All levels', '{}', 'public', 'Bob', null)`, [folder.id], /Folder not found/);
    const [published] = await as(A, `select * from public.publish_collection_safe($1, 'Environment essentials', 'Core words', 'Band 6.0-7.0', array['Climate','climate',' IELTS ','','a','b','c','d'], 'public', 'Alice', null)`, [folder.id]);
    assert.equal(published.word_count, 5, 'duplicates collapsed, subfolder flattened');
    assert.equal(published.version, 1);
    assert.equal(published.visibility, 'public');
    assert.ok(published.tags.length <= 5 && published.tags.includes('climate'), 'tags cleaned: ' + published.tags);
    const snapshot = await db.query<any>(`select word, notes, collocations, word_family, synonyms from public.collection_words where collection_id = $1 order by position`, [published.id]);
    assert.equal(snapshot.rows.length, 5);
    assert.deepEqual(snapshot.rows[0], { word: 'mitigate', notes: '', collocations: ['mitigate risk'], word_family: ['mitigated'], synonyms: ['alt mitigate'] }, 'content columns are snapshotted');

    assert.ok(snapshot.rows.every((row) => row.notes === ''));
    assert.equal((await as(A, "select notes from public.vocabularies where word = 'mitigate'"))[0].notes, 'note on mitigate');
    await as(A, "update public.vocabularies set notes = 'another private note' where word = 'mitigate'");
    // Editing only the description must not bump the version; changing words must.
    const [meta] = await as(A, `select * from public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'public', 'Alice', null)`, [folder.id]);
    assert.equal(meta.version, 1, 'metadata edit keeps version');
    // Content edits are word changes too.
    await as(A, `update public.vocabularies set synonyms = array['lessen'] where word = 'mitigate' and folder_id = $1`, [folder.id]);
    const [contentBump] = await as(A, `select * from public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'public', 'Alice', null)`, [folder.id]);
    assert.equal(contentBump.version, 2, 'content edit bumps version');
    await as(A, `update public.vocabularies set synonyms = array['alt mitigate'] where word = 'mitigate' and folder_id = $1`, [folder.id]);
    await as(A, `select * from public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'public', 'Alice', null)`, [folder.id]);
    await as(A, `insert into public.vocabularies (user_id, folder_id, word, meaning) values ('${A}', $1, 'pollutant', 'chat o nhiem')`, [folder.id]);
    const [bumped] = await as(A, `select * from public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'public', 'Alice', null)`, [folder.id]);
    assert.equal(bumped.version, 4, 'new word bumps version');
    assert.equal(bumped.word_count, 6);

    // Too few words cannot be shared; private can.
    const [small] = await as(A, `insert into public.folders (user_id, name) values ('${A}', 'Tiny') returning id`);
    await fails(A, `select public.publish_collection($1, 'Tiny collection', '', 'All levels', '{}', 'public', 'Alice', null)`, [small.id], /at least 5 words/);
    await as(A, `select public.publish_collection($1, 'Tiny collection', '', 'All levels', '{}', 'private', 'Alice', null)`, [small.id]);

    // --- Visibility ---
    let list = await as(B, `select * from public.list_collections()`);
    assert.equal(list.length, 1);
    assert.equal(list[0].author_name, 'Alice');
    assert.equal(list[0].is_subscribed, false);
    assert.equal((await as(B, `select * from public.list_collections('ENVIRON')`)).length, 1, 'search is case-insensitive');
    assert.equal((await as(B, `select * from public.list_collections('climate')`)).length, 0, 'tags were reset by the later publish');
    assert.equal((await as(B, `select * from public.list_collections(null, 'Band 7.0+')`)).length, 0, 'level filter');
    assert.equal((await as(B, `select * from public.list_collections('%')`)).length, 0, 'wildcards are literal');
    assert.equal((await as(B, `select * from public.collections`)).length, 1, 'B sees public rows only');
    assert.equal((await as(B, `select * from public.collection_words`)).length, 0, 'raw words are not readable by others');
    assert.equal((await as(A, `select * from public.collection_words`)).length, 6, 'owner reads own words');
    const preview = await as(B, `select * from public.get_collection_words($1, 3)`, [published.id]);
    assert.equal(preview.length, 3);
    assert.ok(preview.every((row) => row.notes === ''));
    assert.deepEqual(preview[0].collocations, ['mitigate risk'], 'preview carries content columns');
    await db.exec(`select set_config('request.jwt.claim.sub', '', false)`);

    // --- Subscribe ---
    await as(B, `insert into public.vocabularies (user_id, word, meaning) values ('${B}', 'Emission', 'already have it')`);
    const [sub1] = await as(B, `select public.subscribe_to_collection($1) as r`, [published.id]);
    assert.equal(sub1.r.added, 5, '6 words minus the one B already had');
    assert.equal(sub1.r.skipped, 1);
    const bWords = await as(B, `select word, status, folder_id, notes, collocations, word_family, synonyms, lapses from public.vocabularies where folder_id = $1 order by word`, [sub1.r.folder_id]);
    assert.equal(bWords.length, 5);
    assert.ok(bWords.every((w) => w.status === 'new' && w.lapses === 0), 'fresh progress, nothing inherited');
    assert.deepEqual(bWords.find((w) => w.word === 'mitigate'), { word: 'mitigate', status: 'new', folder_id: sub1.r.folder_id, notes: '', collocations: ['mitigate risk'], word_family: ['mitigated'], synonyms: ['alt mitigate'], lapses: 0 }, 'subscribing copies the content columns');
    await fails(B, `select public.subscribe_to_collection($1)`, [published.id], /already subscribed/);
    await fails(A, `select public.subscribe_to_collection($1)`, [published.id], /your own collection/);
    assert.equal((await db.query<any>(`select subscriber_count from public.collections where id = $1`, [published.id])).rows[0].subscriber_count, 1);
    list = await as(B, `select * from public.list_collections()`);
    assert.equal(list[0].is_subscribed, true);

    // --- Sync only brings new words (with their content columns) ---
    // Notes must stay with the author even on later additions.
    await as(A, `insert into public.vocabularies (user_id, folder_id, word, meaning, collocations) values ('${A}', $1, 'deforestation', 'pha rung', array['rapid deforestation']), ('${A}', $1, 'conserve', 'bao ton', '{}')`, [folder.id]);
    await as(A, "update public.vocabularies set notes = 'private' where word = 'deforestation'");
    await as(A, `select public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'public', 'Alice', null)`, [folder.id]);
    let [mine] = await as(B, `select * from public.list_my_subscriptions()`);
    assert.equal(mine.synced_version, 4);
    assert.equal(mine.version, 5);
    const [synced] = await as(B, `select public.sync_subscription($1) as r`, [published.id]);
    assert.equal(synced.r.added, 2);
    assert.equal((await as(B, "select notes from public.vocabularies where word = 'deforestation'"))[0].notes, '');
    assert.deepEqual((await as(B, `select collocations from public.vocabularies where word = 'deforestation'`))[0].collocations, ['rapid deforestation'], 'sync copies the content columns');
    const [again] = await as(B, `select public.sync_subscription($1) as r`, [published.id]);
    assert.equal(again.r.added, 0, 'second sync adds nothing');
    [mine] = await as(B, `select * from public.list_my_subscriptions()`);
    assert.equal(mine.synced_version, 5);
    await fails(C, `select public.sync_subscription($1)`, [published.id], /not subscribed/);

    // Deleting the local folder: sync recreates it.
    await as(B, `delete from public.folders where id = $1`, [sub1.r.folder_id]);
    await as(A, `insert into public.vocabularies (user_id, folder_id, word, meaning) values ('${A}', $1, 'habitat', 'moi truong song')`, [folder.id]);
    await as(A, `select public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'public', 'Alice', null)`, [folder.id]);
    const [recreated] = await as(B, `select public.sync_subscription($1) as r`, [published.id]);
    assert.ok(recreated.r.folder_id && recreated.r.folder_id !== sub1.r.folder_id, 'folder recreated');

    // --- Unlisted: not enumerable, reachable by id ---
    await as(A, `select public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'unlisted', 'Alice', null)`, [folder.id]);
    assert.equal((await as(C, `select * from public.list_collections()`)).length, 0, 'unlisted is not listed');
    assert.equal((await as(C, `select * from public.collections`)).length, 0, 'unlisted is not selectable');
    assert.equal((await as(C, `select * from public.get_collection($1)`, [published.id])).length, 1, 'but reachable by id');
    const [cSub] = await as(C, `select public.subscribe_to_collection($1) as r`, [published.id]);
    assert.ok(cSub.r.added >= 7);

    // --- Private hides it from everyone but the owner; sync reports it ---
    await as(A, `select public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'private', 'Alice', null)`, [folder.id]);
    assert.equal((await as(C, `select * from public.get_collection($1)`, [published.id])).length, 0);
    assert.equal((await as(A, `select * from public.get_collection($1)`, [published.id])).length, 1, 'owner still sees it');
    await fails(B, `select public.sync_subscription($1)`, [published.id], /no longer sharing/);
    await fails(C, `select public.subscribe_to_collection($1)`, [published.id], /not found/);
    const subs = await as(B, `select * from public.list_my_subscriptions()`);
    assert.equal(subs[0].is_available, false);

    // --- Reports ---
    await as(A, `select public.publish_collection($1, 'Environment essentials', 'New description', 'Band 6.0-7.0', '{}', 'public', 'Alice', null)`, [folder.id]);
    await as(B, `select public.report_collection($1, 'spam', 'looks like spam')`, [published.id]);
    await as(B, `select public.report_collection($1, 'copyright', '')`, [published.id]);
    assert.equal((await db.query<any>(`select reason from public.collection_reports`)).rows.length, 1, 'one report per user, updated');
    await fails(A, `select public.report_collection($1, 'spam', '')`, [published.id], /not found/);
    await fails(B, `select public.report_collection($1, 'bogus', '')`, [published.id], /check constraint/);
    assert.equal((await as(A, `select * from public.collection_reports`)).length, 0, 'owners cannot read reports about them');

    // --- Unsubscribe and counters ---
    await as(B, `delete from public.collection_subscriptions where collection_id = $1`, [published.id]);
    assert.equal((await db.query<any>(`select subscriber_count from public.collections where id = $1`, [published.id])).rows[0].subscriber_count, 1);
    assert.equal((await as(B, `select * from public.collection_subscriptions`)).length, 0);

    // --- Security: clients cannot write shared tables directly ---
    await fails(B, `insert into public.collections (owner_id, title) values ('${B}', 'Forged')`, [], /permission denied/);
    await fails(B, `update public.collections set subscriber_count = 999`, [], /permission denied/);
    await fails(B, `insert into public.collection_subscriptions (collection_id, subscriber_id, synced_version) values ($1, '${B}', 1)`, [published.id], /permission denied/);
    await fails(B, `delete from public.collections where id = $1`, [published.id], /./).catch(() => undefined);
    assert.equal((await db.query<any>(`select count(*)::int as n from public.collections where id = $1`, [published.id])).rows[0].n, 1, 'B cannot delete the collection');

    // --- Deleting the source folder keeps the collection (snapshot) ---
    await as(A, `delete from public.folders where id = $1`, [folder.id]);
    const [orphan] = await db.query<any>(`select source_folder_id, word_count from public.collections where id = $1`, [published.id]).then((r) => r.rows);
    assert.equal(orphan.source_folder_id, null);
    assert.equal(orphan.word_count, 9);

    // --- Anonymous users get nothing ---
    await db.exec(`set role anon`);
    await assert.rejects(() => db.query<any>(`select * from public.list_collections()`), /permission denied/);
    await db.exec(`reset role`);
  }, 120_000);
});

describe('Vocabulary import migrations (real Postgres)', () => {
  it('creates folders and words atomically and preserves edited or studied words', async () => {
    const db = await createTestDatabase({ users: [TEST_USERS.a] });
    const user = TEST_USERS.a;
    const as = asUser(db);
    const run = <T = any>(sql: string, params: unknown[] = []) => as<T>(user, sql, params);

    const folderId = '4c2f6a8e-1b3d-4f59-8a7c-2e6d0b1f9c43';
    const rows = [
      { folder_id: folderId, word: 'pristine', meaning: 'nguyen ven', notes: 'untouched', collocations: ['pristine beach'], word_family: [], synonyms: ['spotless'] },
      { folder_id: folderId, word: 'edited', meaning: 'da sua' },
      { folder_id: folderId, word: 'studied', meaning: 'da hoc' },
    ];
    try {
      await run(`select public.create_vocabulary_import_batch('test.csv', $1::jsonb, $2::jsonb)`, [JSON.stringify(rows), JSON.stringify([{ id: folderId, name: 'Imported topic' }])]);
    } catch (error) {
      throw new Error(`Import RPC failed: ${(error as Error).message}`);
    }
    const [pristine] = await run(`select notes, collocations, word_family, synonyms from public.vocabularies where word = 'pristine'`);
    assert.deepEqual(pristine, { notes: 'untouched', collocations: ['pristine beach'], word_family: [], synonyms: ['spotless'] }, 'imports carry the content columns');
    const [batch] = await run<{ id: string }>(`select id from public.vocabulary_import_batches where file_name = 'test.csv'`);
    await run(`update public.vocabularies set meaning = 'updated' where word = 'edited'`);
    await run(`update public.vocabularies set status = 'learning', repetitions = 1, last_reviewed_at = now() where word = 'studied'`);
    const [deleted] = await run<{ result: { words_deleted: number; words_preserved: number } }>(`select public.delete_vocabulary_import_batch($1) as result`, [batch.id]);
    assert.equal(deleted.result.words_deleted, 1);
    assert.equal(deleted.result.words_preserved, 2);
    assert.deepEqual((await run<{ word: string }>(`select word from public.vocabularies order by word`)).map((row) => row.word), ['edited', 'studied']);

    await assert.rejects(() => run(`select public.create_vocabulary_import_batch('bad.csv', '[{"folder_id":"4c2f6a8e-1b3d-4f59-8a7c-2e6d0b1f9c99","word":"broken","meaning":"x"}]'::jsonb, '[]'::jsonb)`));
    assert.equal((await run<{ count: number }>(`select count(*)::int as count from public.vocabulary_import_batches where file_name = 'bad.csv'`))[0].count, 0);

    // --- Nested folders: "Environment / Climate" arrives as parent then child ---
    const parentId = '6d1e2b3c-4f5a-4b6c-8d7e-9f0a1b2c3d4e';
    const childId = '7e2f3c4d-5a6b-4c7d-9e8f-0a1b2c3d4e5f';
    const [existing] = await run<{ id: string }>(`insert into public.folders (user_id, name) values ('${user}', 'Existing') returning id`);
    const nestedFolders = [
      { id: parentId, name: 'Environment', parent_id: null },
      { id: childId, name: 'Climate', parent_id: parentId },
    ];
    const nestedRows = [
      { folder_id: childId, word: 'glacier', meaning: 'song bang' },
      { folder_id: existing.id, word: 'kept', meaning: 'giu lai' },
    ];
    await run(`select public.create_vocabulary_import_batch('nested.txt', $1::jsonb, $2::jsonb)`, [JSON.stringify(nestedRows), JSON.stringify(nestedFolders)]);
    const [climate] = await run<{ parent_id: string | null }>(`select parent_id from public.folders where id = $1`, [childId]);
    assert.equal(climate.parent_id, parentId, 'child folder points at the parent created in the same batch');
    const [glacier] = await run<{ folder_id: string }>(`select folder_id from public.vocabularies where word = 'glacier'`);
    assert.equal(glacier.folder_id, childId);
    const [nestedBatch] = await run<{ id: string; created_folder_ids: string[] }>(`select id, created_folder_ids from public.vocabulary_import_batches where file_name = 'nested.txt'`);
    assert.deepEqual(nestedBatch.created_folder_ids, [parentId, childId]);

    // Folders without parent_id still work, and a parent owned by someone else is refused.
    const strangerFolder = '8f3a4b5c-6d7e-4f8a-9b0c-1d2e3f4a5b6c';
    await db.exec(`insert into auth.users values ('00000000-0000-0000-0000-00000000000b'); insert into public.folders (id, user_id, name) values ('${strangerFolder}', '00000000-0000-0000-0000-00000000000b', 'Not yours')`);
    await assert.rejects(() => run(`select public.create_vocabulary_import_batch('stolen.txt', $1::jsonb, $2::jsonb)`, [
      JSON.stringify([{ word: 'x', meaning: 'y' }]),
      JSON.stringify([{ id: '9a4b5c6d-7e8f-4a9b-8c1d-2e3f4a5b6c7d', name: 'Intruder', parent_id: strangerFolder }]),
    ]), /violates foreign key/);
    assert.equal((await run<{ count: number }>(`select count(*)::int as count from public.vocabulary_import_batches where file_name = 'stolen.txt'`))[0].count, 0, 'whole batch rolled back');

    // Removing the batch clears the empty child and then its empty parent; the pre-existing folder stays.
    const [nestedDeleted] = await run<{ result: { words_deleted: number; folders_deleted: number } }>(`select public.delete_vocabulary_import_batch($1) as result`, [nestedBatch.id]);
    assert.equal(nestedDeleted.result.words_deleted, 2);
    assert.equal(nestedDeleted.result.folders_deleted, 2, 'child and parent both removed');
    // "Imported topic" still holds the edited and studied words from the first batch, so it stays too.
    assert.deepEqual((await run<{ name: string }>(`select name from public.folders order by name`)).map((row) => row.name), ['Existing', 'Imported topic']);
  }, 120_000);
});
