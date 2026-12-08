# ScholarGate Institute Attendance System — cPanel Deployment Guide

## Requirements
- Standard cPanel Shared Hosting with **PHP 8.2+** (PDO MySQL, OpenSSL, Fileinfo extensions enabled)
- **MySQL 8.0+** or **MariaDB 10.6+**
- **HTTPS (SSL/TLS)** via cPanel AutoSSL / Let's Encrypt (mandatory for Chrome PWA installability)

## Step-by-Step cPanel Installation

1. **Upload Files**
   - Upload the contents of this package to `public_html/` (or a subdirectory such as `public_html/attendance/`) using cPanel File Manager and extract the archive.

2. **Create MySQL Database & User**
   - In cPanel, open **MySQL® Databases**.
   - Create a new database (e.g., `cpaneluser_attendance`).
   - Create a database user with a strong password.
   - Add the user to the database and grant **ALL PRIVILEGES**.

3. **Run the Guided Installer (Recommended)**
   - Visit `https://yourdomain.com/install.php` in Google Chrome.
   - Enter your MySQL host (`localhost`), database name, username, password, HTTPS URL, and initial Administrator account details.
   - Click **Install Database & Create Admin**. This imports `database.sql`, writes `config/config.php`, and creates `config/install.lock`.

   *Alternative Manual Import:*
   - Open **phpMyAdmin** in cPanel, select your database, and import `database.sql`.
   - Copy `config/config.example.php` to `config/config.php` and fill in your database credentials and a 64-character hex `backup_encryption_key`.

4. **Disable / Remove Installer**
   - **Important:** Delete `install.php` from `public_html/` immediately after setup completes.

5. **Verify File Permissions**
   - Directories (`config/`, `uploads/`, `backups/`): `0755` (or `0750` for `backups/`).
   - PHP files (`*.php`): `0644`.
   - `.htaccess` protects `config/`, `includes/`, `backups/`, and `*.sql` from direct HTTP access.

6. **Enable HTTPS (AutoSSL)**
   - In cPanel, open **SSL/TLS Status** and ensure AutoSSL is issued for your domain. `.htaccess` automatically redirects HTTP to HTTPS.

7. **Complete First-Login Institute Settings**
   - Sign in with your Administrator account.
   - Configure your Institute Name, Logo, Address, Contact Number, Principal Name, Academic Session, Working Days, and Time Zone (`Asia/Karachi` default).

8. **Configure Automated Daily Backups (Optional)**
   - In cPanel **Cron Jobs**, add a daily task:
     `/usr/local/bin/php /home/YOUR_CPANEL_USER/public_html/cron_backup.php >/dev/null 2>&1`

9. **Install as Chrome PWA**
   - Open your HTTPS site in Google Chrome (Desktop, Laptop, or Android).
   - Click **Install App** in the top navigation bar (or Chrome's address bar install icon) to run in standalone app mode.
