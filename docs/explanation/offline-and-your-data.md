# Offline use and your data on the device

Many people run FinTrack at home and open it on the way. Then the connection is missing, or the server is. FinTrack still shows what you have opened before. For that it keeps a copy on your device. This page says what is in it, when it goes, and what a lost phone means.

## Read, but not change

Without a connection you see “You are offline” and below it from when the data is. If the network is there but the server does not answer, it says “FinTrack can’t be reached”. Both work the same:

- Pages you have opened before can be read. Others say “Not available offline”.
- Nothing can be changed, exported or shared, and you cannot switch the household.

Why no changes? They would have to wait on the device and be sent later. By then somebody else may have changed the same goal, or your rights may be different. An amount that looks saved and then is not would be worse than a disabled button ([ADR 0014](../adr/0014-offline-read-only.md)).

Changing the language or the appearance does work. It stays on this device.

## What is kept

- Only what you have opened in FinTrack on this device, for the household that is active. Only the newest answers of the server are kept; older ones make room.
- If you turned on notifications for this device: a random-looking value with which FinTrack recognises you after the next sign-in. It does not contain your name or your address ([ADR 0031](../adr/0031-web-push.md#in-the-web-app)).
- Never kept: your password, codes, recovery codes, invitations, exports, and the list of your devices.

The copy lies in the storage of the browser and is not encrypted. FinTrack would have to keep the key right next to it, which would protect nothing. What protects the copy is the lock and the encryption of the device ([ADR 0028](../adr/0028-offline-cache-in-the-app.md)).

## When it is deleted

- when you sign out, also without a connection;
- when the server says that your session is over;
- when somebody else signs in on this device;
- when you switch the household, or your rights in it change;
- after 30 days: no entry is shown longer than that, and nothing at all if the server has not confirmed you for 30 days.

Signing out also ends the notifications on this device. When your session is only over, they come again after you have signed in; if somebody else signs in, they stay off. Notifications that are already on the lock screen stay there until you remove them.

So on a device that is not yours, sign out when you are done. Without a connection signing out deletes the copy too, but the server does not hear of it: end that session from another device, as below.

## Your device is lost

1. Lock or erase the device with the service of its maker, if you can. This protects everything on it, also the copy of FinTrack.
2. Sign in to FinTrack on another device. Open **Profile** → **Active sessions** and choose **Sign out** next to the lost device, or **Sign out everywhere else**.
3. If somebody may know your password, choose **Profile** → **Change password**. This signs out all other devices as well.
4. If your authenticator app was on it, [connect a new one](../how-to/two-factor-sign-in.md#you-lost-your-phone).

After step 2 nobody can load or change anything from the lost device. As soon as FinTrack on it reaches the server, it deletes the copy.

What remains: if the device stays offline and somebody can unlock it, they can still read what you last opened there, for up to 30 days. No server can prevent that. If FinTrack is never opened again, the data lies in the browser until somebody deletes it, but FinTrack does not show it any more.

## Your session ends while you type

Then FinTrack asks “Please sign in again”. What you typed is still there, but only in the memory of the open page. It is never stored. If you close the page, it is gone ([ADR 0005](../adr/0005-re-login-during-input.md)).
