package kg.glasscenter.crm;

import android.app.*;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.SystemClock;
import com.google.androidbrowserhelper.trusted.DelegationService;

public final class CallService extends DelegationService {
    private static final String CHANNEL = "whatsapp-calls-v1";

    @Override public boolean onNotifyNotificationWithChannel(String tag, int id,
            Notification original, String channel) {
        String title = String.valueOf(original.extras.getCharSequence(Notification.EXTRA_TITLE));
        boolean call = title.equals("WhatsApp · Входящий звонок") || title.equals("WhatsApp · Incoming call");
        if (!call || original.actions == null || original.actions.length < 2)
            return super.onNotifyNotificationWithChannel(tag, id, original, channel);
        PendingIntent answer = null, decline = null;
        for (Notification.Action a : original.actions) {
            String text = String.valueOf(a.title);
            if (text.equals("Принять") || text.equals("Answer")) answer = a.actionIntent;
            if (text.equals("Отклонить") || text.equals("Decline")) decline = a.actionIntent;
        }
        if (answer == null || decline == null)
            return super.onNotifyNotificationWithChannel(tag, id, original, channel);
        CharSequence body = original.extras.getCharSequence(Notification.EXTRA_TEXT);
        String identity = body == null || body.length() == 0 ? "Deer CRM" : body.toString();
        NotificationManager manager = getSystemService(NotificationManager.class);
        Uri ring = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel c = new NotificationChannel(CHANNEL, "Звонки WhatsApp", NotificationManager.IMPORTANCE_HIGH);
            c.setSound(ring, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
            c.enableVibration(true);
            manager.createNotificationChannel(c);
            b = new Notification.Builder(this, CHANNEL).setTimeoutAfter(35000);
        } else {
            b = new Notification.Builder(this).setPriority(Notification.PRIORITY_MAX)
                .setSound(ring).setDefaults(Notification.DEFAULT_VIBRATE);
        }
        Intent screen = new Intent(this, IncomingActivity.class)
            .setData(Uri.fromParts("deercall", tag + "/" + id, null))
            .putExtra("answer", answer).putExtra("decline", decline)
            .putExtra("caller", identity)
            .putExtra("tag", tag).putExtra("id", id)
            .putExtra("until", SystemClock.elapsedRealtime() + 35000);
        PendingIntent open = PendingIntent.getActivity(this, id, screen,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        b.setSmallIcon(android.R.drawable.sym_call_incoming).setContentTitle(title)
            .setContentText(identity).setCategory(Notification.CATEGORY_CALL)
            .setVisibility(Notification.VISIBILITY_PUBLIC).setContentIntent(open)
            .setOnlyAlertOnce(true).setAutoCancel(false);
        if (Build.VERSION.SDK_INT < 34 || manager.canUseFullScreenIntent())
            b.setFullScreenIntent(open, true);
        if (Build.VERSION.SDK_INT >= 31) {
            Person caller = new Person.Builder().setName(identity).build();
            b.setStyle(Notification.CallStyle.forIncomingCall(caller, decline, answer));
        } else {
            b.addAction(android.R.drawable.ic_menu_close_clear_cancel, "Отклонить", decline)
             .addAction(android.R.drawable.sym_action_call, "Принять", answer);
        }
        Notification notification = b.build();
        if (Build.VERSION.SDK_INT >= 26) notification.flags |= Notification.FLAG_INSISTENT;
        try { manager.notify(tag, id, notification); return true; }
        catch (SecurityException denied) { return false; }
    }
}
