package kg.glasscenter.crm;

import android.app.*;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.*;
import android.service.notification.StatusBarNotification;
import android.view.*;
import android.widget.*;
import java.util.Objects;

public final class IncomingActivity extends Activity {
    private final Handler timer = new Handler(Looper.getMainLooper());
    private String tag;
    private int id;
    private long until;
    private NotificationManager manager;
    private boolean acting;

    private boolean live() {
        if (SystemClock.elapsedRealtime() >= until) return false;
        for (StatusBarNotification n : manager.getActiveNotifications())
            if (n.getId() == id && Objects.equals(n.getTag(), tag)) return true;
        return false;
    }

    private void check() {
        if (isFinishing()) return;
        if (!live()) finish();
        else timer.postDelayed(this::check, 500);
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        manager = getSystemService(NotificationManager.class);
        tag = getIntent().getStringExtra("tag");
        id = getIntent().getIntExtra("id", -1);
        until = getIntent().getLongExtra("until", 0);
        if (!live()) { finish(); return; }
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        } else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED |
            WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setGravity(Gravity.CENTER);
        page.setBackgroundColor(Color.rgb(14,35,39));
        page.setPadding(dp(24), dp(36), dp(24), dp(42));
        page.addView(label("DEER CRM", 14, 0xFF8DDECA));
        page.addView(new View(this), new LinearLayout.LayoutParams(1,0,1));
        ImageView icon = new ImageView(this);
        icon.setImageResource(android.R.drawable.sym_call_incoming);
        icon.setColorFilter(0xFF8DDECA);
        page.addView(icon, dp(64), dp(64));
        String caller = getIntent().getStringExtra("caller");
        if (caller == null || caller.equals("Deer CRM")) caller = "WhatsApp";
        int split = caller.lastIndexOf(" · +");
        TextView name = label(split > 0 ? caller.substring(0, split) : caller, 28, Color.WHITE);
        name.setMaxLines(2);
        name.setEllipsize(android.text.TextUtils.TruncateAt.END);
        page.addView(name);
        if (split > 0) page.addView(label(caller.substring(split + 3), 21, Color.WHITE));
        page.addView(label("WhatsApp · Входящий звонок", 16, 0xFFC8DAD8));
        page.addView(new View(this), new LinearLayout.LayoutParams(1,0,2));
        LinearLayout actions = new LinearLayout(this);
        button(actions, "Отклонить", "decline", 0xFFC33443);
        button(actions, "Принять", "answer", 0xFF08795E);
        page.addView(actions, -1, -2);
        setContentView(page);
        check();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private TextView label(String text, int size, int color) {
        TextView v = new TextView(this);
        v.setText(text);
        v.setTextSize(size);
        v.setTextColor(color);
        v.setGravity(Gravity.CENTER);
        v.setPadding(0,dp(8),0,dp(8));
        return v;
    }

    private void button(LinearLayout parent, String title, String action, int color) {
        Button b = new Button(this);
        b.setText(title);
        b.setAllCaps(false);
        b.setTextColor(Color.WHITE);
        b.setTextSize(16);
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(32));
        bg.setColor(color);
        b.setBackground(bg);
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(64), 1);
        params.setMargins(dp(4),0,dp(4),0);
        parent.addView(b, params);
        b.setOnClickListener(view -> {
            if (acting || !live()) return;
            acting = true;
            PendingIntent intent = getIntent().getParcelableExtra(action);
            try {
                intent.send();
                manager.cancel(tag, id);
            } catch (PendingIntent.CanceledException ignored) {
                Toast.makeText(this, "Вызов завершён", Toast.LENGTH_SHORT).show();
            }
            finish();
        });
    }

    @Override protected void onDestroy() {
        timer.removeCallbacksAndMessages(null);
        super.onDestroy();
    }
}
