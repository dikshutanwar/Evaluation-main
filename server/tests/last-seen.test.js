const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');

let t, ann, bob, cat;

before(async () => {
	t = await startTestServer();
	[ann, bob, cat] = [await t.register('Ann'), await t.register('Bob'), await t.register('Cat')];
	await t.api('POST', '/chats', { token: ann.token, body: { userId: bob.user._id } });
});
after(() => t.stop());

const partnerOf = async (token) => (await t.api('GET', '/chats', { token })).body.chats[0].partner;
// The next `isOnline` event with this `online` value (connecting also sends one, with online: true)
const presence = (socket, online, ms = 3000) =>
	new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(new Error(`timed out waiting for online: ${online}`)), ms);
		const listener = (event) => {
			if (event.online !== online) return;
			clearTimeout(timer);
			socket.off('isOnline', listener);
			resolve(event);
		};
		socket.on('isOnline', listener);
	});
const quiet = (socket, event, ms = 300) =>
	new Promise((resolve, reject) => {
		const fail = () => reject(new Error(`did not expect "${event}"`));
		socket.once(event, fail);
		setTimeout(() => {
			socket.off(event, fail);
			resolve();
		}, ms);
	});

test('a new account has no "last seen" yet', async () => {
	const partner = await partnerOf(ann.token);
	assert.equal(partner.lastSeenAt, null);
});

test('when the last app closes, the chat partner gets "offline" with lastSeenAt, and the same time survives a reload', async () => {
	const a = await t.socketFor(ann.token);
	const online = presence(a, true);
	const b = await t.socketFor(bob.token);
	await online;
	const before = Date.now();

	const offline = presence(a, false);
	b.close();
	const event = await offline;
	assert.equal(event.userId, bob.user._id);
	assert.equal(event.online, false);
	const seen = new Date(event.lastSeenAt).getTime();
	assert.ok(seen >= before - 1000 && seen <= Date.now(), 'lastSeenAt is the time Bob left');

	const partner = await partnerOf(ann.token);
	assert.equal(partner.online, false);
	assert.equal(new Date(partner.lastSeenAt).toISOString(), event.lastSeenAt);
});

test('closing one of two open apps keeps the person online and does not change lastSeenAt', async () => {
	const a = await t.socketFor(ann.token);
	const stored = (await partnerOf(ann.token)).lastSeenAt;
	const online = presence(a, true);
	const phone = await t.socketFor(bob.token);
	await online;
	const laptop = await t.socketFor(bob.token);

	const silence = quiet(a, 'isOnline');
	phone.close();
	await silence;
	const partner = await partnerOf(ann.token);
	assert.equal(partner.online, true);
	assert.equal(partner.lastSeenAt, stored);

	const offline = presence(a, false);
	laptop.close();
	await offline;
});

test('someone who shares no chat with the person never learns when they left', async () => {
	const a = await t.socketFor(ann.token);
	const c = await t.socketFor(cat.token);
	const online = presence(a, true);
	const b = await t.socketFor(bob.token);
	await online;

	const silence = quiet(c, 'isOnline');
	const offline = presence(a, false); // Ann, who does chat with Bob, still hears it
	b.close();
	await Promise.all([silence, offline]);
});
