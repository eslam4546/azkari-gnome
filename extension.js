import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';

import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import { AZKARI_CONFIG, PrayerCalculator } from './azkariData.js';

const PRAYER_NAMES_AR = {
    fajr: 'الفجر',
    dhuhr: 'الظهر',
    asr: 'العصر',
    maghrib: 'المغرب',
    isha: 'العشاء',
};

const AzkariIndicator = GObject.registerClass(
class AzkariIndicator extends PanelMenu.Button {
    _init() {
        super._init(0.5, 'Azkari Indicator');

        this._calculator = new PrayerCalculator();
        this._notifiedDate = '';
        this._notifiedPeriods = new Set();
        this._activeCategory = 'morning';
        this._currentIndex = 0;
        this._currentCount = 0;

        this._label = new St.Label({
            text: '📿 أذكاري',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this.add_child(this._label);

        this._buildViewerCard();
        this._updateState();

        this._timerId = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 60, () => {
            this._updateState();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _buildViewerCard() {
        const containerItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
        });

        // الحاوية الرئيسية بنفس ألوان #1e1e2e وعرض 520px
        const cardBox = new St.BoxLayout({
            vertical: true,
            style: 'background-color: #1e1e2e; border-radius: 12px; padding: 16px; width: 520px;',
        });

        // 1. العنوان العلوي
        this._headerLabel = new St.Label({
            text: '☀️ أذكار الصباح',
            x_align: Clutter.ActorAlign.CENTER,
            style: 'color: #cdd6f4; font-size: 14pt; font-weight: bold; margin-bottom: 12px;',
        });
        cardBox.add_child(this._headerLabel);

        // 2. صندوق نص الذكر (#313244)
        const textBox = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            style: 'background-color: #313244; border-radius: 8px; padding: 24px 20px; margin-bottom: 14px; min-height: 110px;',
        });

        this._dhikrLabel = new St.Label({
            text: '',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: true,
            style: 'color: #ffffff; font-size: 15pt; text-align: center;',
        });
        this._dhikrLabel.clutter_text.set_line_wrap(true);
        this._dhikrLabel.clutter_text.set_line_wrap_mode(Pango.WrapMode.WORD_CHAR);
        textBox.add_child(this._dhikrLabel);
        cardBox.add_child(textBox);

        // 3. زر العداد التفاعلي (#a6e3a1)
        this._countBtn = new St.Button({
            label: 'تسبيح: 0 / 1',
            x_expand: true,
            style: 'background-color: #a6e3a1; color: #1e1e2e; font-size: 13pt; font-weight: bold; border-radius: 8px; padding: 10px 16px; margin: 0 36px 14px 36px;',
        });
        this._countBtn.connect('clicked', () => {
            this._incrementCounter();
        });
        cardBox.add_child(this._countBtn);

        // 4. شريط التنقل السفلي (السابق | المؤشر | التالي)
        const navBox = new St.BoxLayout({
            x_expand: true,
            style: 'margin-top: 4px;',
        });

        const nextBtn = new St.Button({
            label: '▶ التالي',
            style: 'background-color: #45475a; color: #ffffff; border-radius: 6px; padding: 6px 16px; font-weight: bold;',
        });
        nextBtn.connect('clicked', () => {
            this._next();
        });

        this._progressLabel = new St.Label({
            text: '1 / 5',
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'color: #a6adc8; font-size: 11pt;',
        });

        const prevBtn = new St.Button({
            label: 'السابق ◀',
            style: 'background-color: #45475a; color: #ffffff; border-radius: 6px; padding: 6px 16px; font-weight: bold;',
        });
        prevBtn.connect('clicked', () => {
            this._prev();
        });

        navBox.add_child(nextBtn);
        navBox.add_child(this._progressLabel);
        navBox.add_child(prevBtn);
        cardBox.add_child(navBox);

        containerItem.add_child(cardBox);
        this.menu.addMenuItem(containerItem);
    }

    _refreshMenuContent() {
        const catObj = AZKARI_CONFIG.categories[this._activeCategory] || AZKARI_CONFIG.categories.morning;
        const items = catObj.items;
        if (this._currentIndex >= items.length)
            this._currentIndex = 0;

        const currentItem = items[this._currentIndex];
        const target = currentItem.count || 1;

        this._headerLabel.text = catObj.title;
        this._dhikrLabel.text = currentItem.text;
        this._progressLabel.text = `${this._currentIndex + 1} / ${items.length}`;

        if (this._currentCount >= target) {
            this._countBtn.label = `✔ اكتمل (${this._currentCount} / ${target})`;
            this._countBtn.set_style('background-color: #89b4fa; color: #1e1e2e; font-size: 13pt; font-weight: bold; border-radius: 8px; padding: 10px 16px; margin: 0 36px 14px 36px;');
        } else {
            this._countBtn.label = `تسبيح: ${this._currentCount} / ${target}`;
            this._countBtn.set_style('background-color: #a6e3a1; color: #1e1e2e; font-size: 13pt; font-weight: bold; border-radius: 8px; padding: 10px 16px; margin: 0 36px 14px 36px;');
        }
    }

    _incrementCounter() {
        const items = AZKARI_CONFIG.categories[this._activeCategory].items;
        const target = items[this._currentIndex].count || 1;
        this._currentCount += 1;

        if (this._currentCount >= target && this._currentIndex < items.length - 1) {
            this._currentIndex += 1;
            this._currentCount = 0;
        }
        this._refreshMenuContent();
    }

    _next() {
        const items = AZKARI_CONFIG.categories[this._activeCategory].items;
        if (this._currentIndex < items.length - 1) {
            this._currentIndex += 1;
            this._currentCount = 0;
            this._refreshMenuContent();
        }
    }

    _prev() {
        if (this._currentIndex > 0) {
            this._currentIndex -= 1;
            this._currentCount = 0;
            this._refreshMenuContent();
        }
    }

    _notifyOnce(periodKey, title, body, todayStr) {
        if (this._notifiedDate !== todayStr) {
            this._notifiedDate = todayStr;
            this._notifiedPeriods.clear();
        }
        if (!this._notifiedPeriods.has(periodKey)) {
            Main.notify(title, body);
            this._notifiedPeriods.add(periodKey);
        }
    }

    _updateState() {
        const now = new Date();
        const todayStr = now.toISOString().slice(0, 10);
        const times = this._calculator.getTimes(now);
        const afterMs = AZKARI_CONFIG.afterPrayerMinutes * 60 * 1000;

        let barText = '';
        let periodKey = null;
        let notifyTitle = '';
        let notifyBody = '';
        let newCategory = 'morning';

        for (const pKey of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha']) {
            const pTime = times[pKey].getTime();
            if (now.getTime() >= pTime && now.getTime() < pTime + afterMs) {
                const pAr = PRAYER_NAMES_AR[pKey];
                barText = `🕌 أذكار بعد صلاة ${pAr}`;
                periodKey = `after_${pKey}`;
                notifyTitle = `أذكار بعد صلاة ${pAr}`;
                notifyBody = 'حان الآن موعد أذكار ما بعد الصلاة.';
                newCategory = 'after_prayer';
                break;
            }
        }

        if (!barText) {
            const morningStart = times.fajr.getTime() + afterMs;
            if (now.getTime() >= morningStart && now.getTime() < times.dhuhr.getTime()) {
                barText = '☀️ ورد أذكار الصباح';
                periodKey = 'morning';
                notifyTitle = 'أذكار الصباح';
                notifyBody = 'حان الآن موعد ورد أذكار الصباح.';
                newCategory = 'morning';
            }
        }

        if (!barText) {
            const eveningStart = times.asr.getTime() + afterMs;
            if (now.getTime() >= eveningStart && now.getTime() < times.isha.getTime()) {
                barText = '🌙 ورد أذكار المساء';
                periodKey = 'evening';
                notifyTitle = 'أذكار المساء';
                notifyBody = 'حان الآن موعد ورد أذكار المساء.';
                newCategory = 'evening';
            }
        }

        if (!barText) {
            const sleepStart = new Date(now);
            sleepStart.setHours(AZKARI_CONFIG.sleepStartHour, AZKARI_CONFIG.sleepStartMinute, 0, 0);
            const sleepEnd = new Date(now);
            sleepEnd.setHours(AZKARI_CONFIG.sleepEndHour, AZKARI_CONFIG.sleepEndMinute, 0, 0);

            if (now >= sleepStart || now < sleepEnd) {
                barText = '🛌 ورد أذكار النوم';
                periodKey = 'sleep';
                notifyTitle = 'أذكار النوم';
                notifyBody = 'لا تنسَ أذكار النوم قبل أن تنام.';
                newCategory = 'sleep';
            }
        }

        if (!barText) {
            for (const rem of AZKARI_CONFIG.weeklyReminders) {
                if (now.getDay() === rem.weekday && now.getHours() >= rem.notifyHour) {
                    const dhuhrEnd = times.dhuhr.getTime() + afterMs;
                    if (now.getTime() >= dhuhrEnd && now.getTime() < times.asr.getTime()) {
                        barText = `📅 ${rem.title}`;
                        periodKey = `weekly_${rem.weekday}`;
                        notifyTitle = 'تذكير اليوم';
                        notifyBody = rem.title;
                        newCategory = 'morning';
                        break;
                    }
                }
            }
        }

        if (!barText) {
            const list = AZKARI_CONFIG.generalAdhkar;
            const idx = (now.getHours() * 6 + Math.floor(now.getMinutes() / 10)) % list.length;
            barText = `📿 ${list[idx]}`;
            newCategory = now.getHours() >= 15 ? 'evening' : 'morning';
        }

        if (periodKey)
            this._notifyOnce(periodKey, notifyTitle, notifyBody, todayStr);

        if (barText.length > AZKARI_CONFIG.maxBarLength)
            barText = `${barText.slice(0, AZKARI_CONFIG.maxBarLength - 1)}…`;

        this._label.text = barText;

        if (this._activeCategory !== newCategory) {
            this._activeCategory = newCategory;
            this._currentIndex = 0;
            this._currentCount = 0;
        }
        this._refreshMenuContent();
    }

    destroy() {
        if (this._timerId) {
            GLib.Source.remove(this._timerId);
            this._timerId = null;
        }
        super.destroy();
    }
});

export default class AzkariExtension extends Extension {
    enable() {
        this._indicator = new AzkariIndicator();
        Main.panel.addToStatusArea(this.uuid, this._indicator, 1, 'left');
    }

    disable() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }
}