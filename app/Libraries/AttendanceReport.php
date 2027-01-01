<?php

namespace App\Libraries;

use App\Models\AttendanceSessionModel;
use Config\Attendance;
use DateTimeImmutable;
use DateTimeZone;

/** Builds per-day and per-month on-site totals from attendance sessions and their location trail. */
final class AttendanceReport
{
    /** On-site time may fall short of the shift by this much before a day counts as short (seconds). */
    private const SHORT_DAY_TOLERANCE_SECONDS = 900;

    /** @return array{from: string, to: string} */
    public static function monthRange(string $month): array
    {
        $start = new DateTimeImmutable($month . '-01');
        return ['from' => $start->format('Y-m-d'), 'to' => $start->modify('last day of this month')->format('Y-m-d')];
    }

    /** Sessions in the date range (mapped). Durations are the stored on-site seconds. */
    public static function sessions(string $from, string $to, string $employeeId = ''): array
    {
        $filters = ['from' => $from, 'to' => $to];
        if ($employeeId !== '') {
            $filters['employeeId'] = $employeeId;
        }
        $rows = (new AttendanceSessionModel())->listQuery($filters)->get()->getResultArray();
        return array_map(fn ($row) => AttendanceSessionModel::present($row, false), $rows);
    }

    /**
     * Seconds on site. Time between two consecutive points counts when both ends are inside the boundary,
     * however long the gap, so weak internet or a dead battery does not zero the day. When the phone goes
     * quiet after an inside point and is next seen outside, or not at all, the silence counts up to the
     * configured allowance. An open session stops at check-in plus the shift length, and an auto-closed one
     * at its check-out time.
     */
    public static function onSiteSeconds(array $row, array $points): int
    {
        $allowance = config(Attendance::class)->silenceAllowanceSeconds;
        $radius = isset($row['project_radius_m']) ? (float) $row['project_radius_m'] : null;
        $timeline = [[Clock::timestamp($row['check_in_at']), (bool) $row['check_in_inside']]];
        foreach ($points as $point) {
            $inside = self::wasInside($point['inside_boundary'], $point['distance_m'], $point['accuracy'], $radius);
            if ($inside !== null) {
                $timeline[] = [Clock::timestamp($point['captured_at']), $inside];
            }
        }

        $checkOut = $row['check_out_at'] === null ? null : Clock::timestamp($row['check_out_at']);
        $autoClosed = str_contains((string) $row['exceptions'], 'AUTO_CLOSED');
        if ($checkOut !== null && ! $autoClosed) {
            $inside = self::wasInside($row['check_out_inside'], $row['check_out_distance_m'], $row['check_out_accuracy'], $radius);
            if ($inside !== null) {
                $timeline[] = [$checkOut, $inside];
            }
        }
        usort($timeline, fn ($a, $b) => $a[0] <=> $b[0]);

        $deadline = match (true) {
            $row['status'] === 'active' => Clock::timestamp($row['check_in_at']) + (int) round(($row['employee_shift_hours'] ?? 8) * 3600),
            $autoClosed                 => $checkOut,
            default                     => null,
        };
        $seconds = 0;
        for ($i = 1, $count = count($timeline); $i < $count; $i++) {
            [$from, $fromInside] = $timeline[$i - 1];
            [$to, $toInside] = $timeline[$i];
            if (! $fromInside) {
                continue;
            }
            if (! $toInside) {
                $to = min($to, $from + $allowance);
            }
            $seconds += max(0, ($deadline === null ? $to : min($to, $deadline)) - $from);
        }

        [$last, $lastInside] = end($timeline);
        if ($checkOut !== null && $lastInside) {
            $seconds += max(0, min($checkOut - $last, $allowance));
        }
        return $seconds;
    }

    /**
     * Whether a stored reading was on site, allowing for its GPS accuracy. Readings saved before that allowance
     * existed are judged again here. Null when there is no reading or it is too rough to tell.
     */
    private static function wasInside(mixed $inside, mixed $distance, mixed $accuracy, ?float $radius): ?bool
    {
        if ($inside === null) {
            return null;
        }
        if ((bool) $inside) {
            return true;
        }
        if ($distance === null || $accuracy === null || $radius === null) {
            return false;
        }
        $limit = config(Attendance::class)->maxAccuracyMeters;
        if ((float) $distance - min((float) $accuracy, $limit) <= $radius) {
            return true;
        }
        return (float) $accuracy > $limit ? null : false;
    }

    /** Recalculates and stores a session's on-site seconds from its current location trail. */
    public static function refreshDuration(string $sessionId): void
    {
        $db = db_connect();
        $row = $db->table('attendance_sessions s')
            ->select('s.*, e.shift_hours AS employee_shift_hours, p.radius_m AS project_radius_m')
            ->join('employees e', 'e.id = s.employee_id', 'left')
            ->join('projects p', 'p.id = s.project_id', 'left')
            ->where('s.id', $sessionId)
            ->get()->getRowArray();
        if (! $row) {
            return;
        }
        $points = $db->table('attendance_location_logs')
            ->select('captured_at, inside_boundary, distance_m, accuracy')
            ->where('session_id', $sessionId)
            ->orderBy('captured_at', 'ASC')
            ->get()->getResultArray();

        $db->table('attendance_sessions')->where('id', $sessionId)->update([
            'duration_seconds' => self::onSiteSeconds($row, $points),
        ]);
    }

    /** One row per attendance date, summing every session that started that day. */
    public static function days(array $sessions): array
    {
        $days = [];
        foreach ($sessions as $session) {
            $date = $session['attendanceDate'];
            $day = $days[$date] ?? ['date' => $date, 'sessions' => 0, 'totalSeconds' => 0, 'firstCheckIn' => null, 'lateMinutes' => null, 'isLate' => false, 'lastCheckOut' => null, 'openSessions' => 0, 'exceptions' => []];
            $day['sessions']++;
            $day['totalSeconds'] += $session['durationSeconds'];
            $checkIn = $session['checkIn']['at'];
            $checkOut = $session['checkOut']['at'] ?? null;
            if ($day['firstCheckIn'] === null || $checkIn < $day['firstCheckIn']) {
                $day['firstCheckIn'] = $checkIn;
                $day['lateMinutes'] = $session['lateMinutes'];
                $day['isLate'] = $session['isLate'];
            }
            if ($checkOut !== null && ($day['lastCheckOut'] === null || $checkOut > $day['lastCheckOut'])) {
                $day['lastCheckOut'] = $checkOut;
            }
            if ($session['status'] === 'active') {
                $day['openSessions']++;
            }
            $day['exceptions'] = array_values(array_unique([...$day['exceptions'], ...$session['exceptions']]));
            $days[$date] = $day;
        }
        ksort($days);
        return array_values($days);
    }

    /** Adds an absent row for every date in the range, up to and including today, that has no attendance. */
    public static function withAbsences(array $days, string $from, string $to, string $timezone): array
    {
        $last = min($to, (new DateTimeImmutable('now', new DateTimeZone($timezone)))->format('Y-m-d'));
        $byDate = array_column($days, null, 'date');
        for ($date = new DateTimeImmutable($from); $date->format('Y-m-d') <= $last; $date = $date->modify('+1 day')) {
            $key = $date->format('Y-m-d');
            $byDate[$key] ??= ['date' => $key, 'absent' => true, 'sessions' => 0, 'totalSeconds' => 0, 'firstCheckIn' => null, 'lateMinutes' => null, 'isLate' => false, 'lastCheckOut' => null, 'openSessions' => 0, 'exceptions' => []];
        }
        ksort($byDate);
        return array_values($byDate);
    }

    public static function summary(array $days, ?float $shiftHours = null): array
    {
        $seconds = array_sum(array_column($days, 'totalSeconds'));
        $expected = $shiftHours === null ? null : (int) round($shiftHours * 3600);
        return [
            'daysPresent'        => count($days),
            'sessions'           => array_sum(array_column($days, 'sessions')),
            'totalSeconds'       => $seconds,
            'totalHours'         => round($seconds / 3600, 2),
            'daysWithExceptions' => count(array_filter($days, fn ($day) => $day['exceptions'] !== [])),
            'daysLate'           => count(array_filter($days, fn ($day) => $day['isLate'])),
            'openSessions'       => array_sum(array_column($days, 'openSessions')),
            'expectedSeconds'    => $expected,
            'daysShort'          => $expected === null ? 0 : count(array_filter(
                $days,
                fn ($day) => $day['openSessions'] === 0
                    && $day['totalSeconds'] + self::SHORT_DAY_TOLERANCE_SECONDS < $expected
            )),
        ];
    }
}
