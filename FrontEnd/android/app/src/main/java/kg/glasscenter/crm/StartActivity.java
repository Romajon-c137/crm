package kg.glasscenter.crm;

import android.app.*;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

public final class StartActivity extends LauncherActivity {
    @Override protected boolean shouldLaunchImmediately() {
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS) != android.content.pm.PackageManager.PERMISSION_GRANTED &&
            !getPreferences(0).getBoolean("notificationAsked", false)) {
            getPreferences(0).edit().putBoolean("notificationAsked", true).apply();
            requestPermissions(new String[]{android.Manifest.permission.POST_NOTIFICATIONS}, 71);
            return false;
        }
        return readyForCalls();
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(code, permissions, grants);
        if (code == 71 && (grants.length == 0 || grants[0] != 0 || readyForCalls())) launchTwa();
    }

    private boolean readyForCalls() {
        if (Build.VERSION.SDK_INT < 34 ||
            getSystemService(NotificationManager.class).canUseFullScreenIntent() ||
            getPreferences(0).getBoolean("asked", false)) return true;
        getPreferences(0).edit().putBoolean("asked", true).apply();
        new AlertDialog.Builder(this)
            .setTitle("Входящие звонки WhatsApp")
            .setMessage("Разрешите полноэкранные вызовы на заблокированном экране. После входа в CRM включите уведомления кнопкой со значком звука.")
            .setPositiveButton("Открыть настройки", (d,w) -> {
                Intent settings = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT,
                    Uri.parse("package:" + getPackageName()));
                try { startActivityForResult(settings, 72); }
                catch (android.content.ActivityNotFoundException e) { launchTwa(); }
            }).setNegativeButton("Позже", (d,w) -> launchTwa())
            .setOnCancelListener(d -> launchTwa()).show();
        return false;
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        if (request == 72) launchTwa();
        else super.onActivityResult(request, result, data);
    }
}
