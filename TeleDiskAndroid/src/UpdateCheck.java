package net.antoniofradique.teledisk;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;

final class UpdateCheck {
    private static final String ENDPOINT =
        "https://api.github.com/repos/Fradiqueland/teledisk/releases/tags/android-latest";

    // This is a user-initiated metadata check. No Telegram credentials or device data.
    static String fetch() throws IOException {
        HttpsURLConnection http = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        http.setInstanceFollowRedirects(false);
        http.setConnectTimeout(8000);
        http.setReadTimeout(10000);
        http.setUseCaches(false);
        http.setRequestProperty("User-Agent", "TeleDisk-Android");
        http.setRequestProperty("Accept", "application/vnd.github+json");
        try {
            if (http.getResponseCode() != 200) throw new IOException("update");
            try (InputStream input = http.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int n;
                while ((n = input.read(buffer)) != -1) {
                    if (out.size() + n > 131072) throw new IOException("update");
                    out.write(buffer, 0, n);
                }
                return out.toString("UTF-8");
            }
        } finally {
            http.disconnect();
        }
    }
}
