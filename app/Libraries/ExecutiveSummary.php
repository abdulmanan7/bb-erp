<?php

namespace App\Libraries;

use App\Models\HeadModel;
use App\Models\SettingModel;
use CodeIgniter\Database\BaseConnection;
use DateTimeImmutable;

/**
 * Company position for the CEO. Cash figures use the same rule as the admin dashboard:
 * receipt vouchers are cash in, payment vouchers are cash out, dated by voucher date.
 */
final class ExecutiveSummary
{
    private const TREND_MONTHS = 6;
    private const LARGEST_PAYMENTS = 5;
    private const HEAD_VOUCHERS = 50;

    private const CASH_IN = "COALESCE(SUM(CASE WHEN v.type = 'Receipt' THEN v.amount ELSE 0 END), 0)";
    private const CASH_OUT = "COALESCE(SUM(CASE WHEN v.type = 'Payment' THEN v.amount ELSE 0 END), 0)";

    public function summary(string $from, string $to): array
    {
        [$previousFrom, $previousTo] = self::previousRange($from, $to);
        $roster = AttendanceRoster::forDate(AttendanceRoster::today());

        return [
            'currency'        => $this->currency(),
            'range'           => ['from' => $from, 'to' => $to],
            'cash'            => $this->cash($from, $to),
            'previous'        => ['from' => $previousFrom, 'to' => $previousTo] + $this->cash($previousFrom, $previousTo),
            'overallBalance'  => $this->cash()['net'],
            'heads'           => $this->heads($from, $to),
            'trend'           => $this->trend($to),
            'outstanding'     => $this->outstanding(),
            'largestPayments' => $this->vouchers(['v.type' => 'Payment'], $from, $to, 'v.amount', self::LARGEST_PAYMENTS),
            'team'            => [
                'total'         => count($roster['employees']),
                'pendingLeaves' => $this->db()->table('leave_requests')->where('status', 'pending')->countAllResults(),
            ] + $roster['counts'],
        ];
    }

    /** One account head: totals, sub-head split and its latest vouchers in the range. */
    public function head(string $id, string $from, string $to): ?array
    {
        $head = (new HeadModel())->find($id);
        if (! $head) {
            return null;
        }

        $subHeads = $this->db()->table('vouchers v')
            ->select('v.sub_head_id AS id, MAX(s.name) AS name, ' . self::CASH_IN . ' AS cash_in, ' . self::CASH_OUT . ' AS cash_out', false)
            ->join('sub_heads s', 's.id = v.sub_head_id', 'left')
            ->where(['v.head_id' => $id, 'v.v_date >=' => $from, 'v.v_date <=' => $to])
            ->groupBy('v.sub_head_id')
            ->get()->getResultArray();
        $subHeads = array_map(fn ($r) => [
            'id'   => $r['id'],
            'name' => $r['name'] ?? 'No sub-head',
        ] + self::amounts($r), $subHeads);
        usort($subHeads, self::byActivity(...));

        return [
            'currency' => $this->currency(),
            'range'    => ['from' => $from, 'to' => $to],
            'head'     => HeadModel::map($head),
            'cash'     => $this->cash($from, $to, $id),
            'allTime'  => $this->cash(null, null, $id),
            'subHeads' => $subHeads,
            'vouchers' => $this->vouchers(['v.head_id' => $id], $from, $to, 'v.v_date', self::HEAD_VOUCHERS),
        ];
    }

    /**
     * The range to compare against. A range starting on the 1st is compared with the same days
     * N months earlier (N = months covered); any other range with the same number of days just before it.
     *
     * @return array{0: string, 1: string}
     */
    public static function previousRange(string $from, string $to): array
    {
        $start = new DateTimeImmutable($from);
        $end = new DateTimeImmutable($to);
        if ($start->format('j') !== '1') {
            $days = (int) $start->diff($end)->days + 1;
            return [$start->modify("-{$days} days")->format('Y-m-d'), $start->modify('-1 day')->format('Y-m-d')];
        }

        $months = ((int) $end->format('Y') - (int) $start->format('Y')) * 12 + (int) $end->format('n') - (int) $start->format('n') + 1;
        $endMonth = $end->modify('first day of this month')->modify("-{$months} months");
        $lastDay = (int) $endMonth->format('t');
        $day = $end->format('j') === $end->format('t') ? $lastDay : min((int) $end->format('j'), $lastDay);
        return [$start->modify("-{$months} months")->format('Y-m-d'), $endMonth->format('Y-m-') . sprintf('%02d', $day)];
    }

    private function cash(?string $from = null, ?string $to = null, ?string $headId = null): array
    {
        $q = $this->db()->table('vouchers v')
            ->select(self::CASH_IN . ' AS cash_in, ' . self::CASH_OUT . ' AS cash_out, COUNT(*) AS voucher_count', false);
        if ($from !== null) {
            $q->where('v.v_date >=', $from)->where('v.v_date <=', $to);
        }
        if ($headId !== null) {
            $q->where('v.head_id', $headId);
        }
        $row = $q->get()->getRowArray();
        return self::amounts($row) + ['voucherCount' => (int) $row['voucher_count']];
    }

    /** Every head, including idle ones. Vouchers whose head was deleted are kept so the totals add up. */
    private function heads(string $from, string $to): array
    {
        $totals = fn (bool $inRange) => array_column(
            ($inRange
                ? $this->db()->table('vouchers v')->where('v.v_date >=', $from)->where('v.v_date <=', $to)
                : $this->db()->table('vouchers v'))
                ->select('v.head_id, ' . self::CASH_IN . ' AS cash_in, ' . self::CASH_OUT . ' AS cash_out', false)
                ->groupBy('v.head_id')
                ->get()->getResultArray(),
            null,
            'head_id'
        );
        $range = $totals(true);
        $allTime = $totals(false);

        $rows = [];
        foreach ((new HeadModel())->allMapped() as $head) {
            $rows[] = [
                'id'      => $head['id'],
                'name'    => $head['name'],
                'type'    => $head['type'],
                'group'   => $head['group'],
            ] + self::amounts($range[$head['id']] ?? []) + ['allTime' => self::amounts($allTime[$head['id']] ?? [])];
            unset($range[$head['id']], $allTime[$head['id']]);
        }
        if ($allTime !== []) {
            $sum = fn (array $set) => self::amounts([
                'cash_in'  => array_sum(array_column($set, 'cash_in')),
                'cash_out' => array_sum(array_column($set, 'cash_out')),
            ]);
            $rows[] = ['id' => '', 'name' => 'No account head', 'type' => '', 'group' => ''] + $sum($range) + ['allTime' => $sum($allTime)];
        }
        usort($rows, self::byActivity(...));
        return $rows;
    }

    private function trend(string $to): array
    {
        $lastMonth = (new DateTimeImmutable($to))->modify('first day of this month');
        $firstMonth = $lastMonth->modify('-' . (self::TREND_MONTHS - 1) . ' months');
        $rows = array_column(
            $this->db()->table('vouchers v')
                ->select("DATE_FORMAT(v.v_date, '%Y-%m') AS month, " . self::CASH_IN . ' AS cash_in, ' . self::CASH_OUT . ' AS cash_out', false)
                ->where('v.v_date >=', $firstMonth->format('Y-m-d'))
                ->where('v.v_date <=', $lastMonth->format('Y-m-t'))
                ->groupBy('month')
                ->get()->getResultArray(),
            null,
            'month'
        );

        return array_map(function (int $offset) use ($firstMonth, $rows) {
            $month = $firstMonth->modify("+{$offset} months")->format('Y-m');
            return ['month' => $month] + self::amounts($rows[$month] ?? []);
        }, range(0, self::TREND_MONTHS - 1));
    }

    /** Money still to be paid or collected, as of now. */
    private function outstanding(): array
    {
        $balances = $this->db()->query(
            'SELECT b.type, SUM(GREATEST(b.total - b.paid, 0)) AS balance, SUM(b.total > b.paid) AS open_count
             FROM (
                 SELECT p.id, p.type, p.total, COALESCE(SUM(v.amount), 0) AS paid
                 FROM payments p LEFT JOIN vouchers v ON v.payment_id = p.id
                 GROUP BY p.id, p.type, p.total
             ) b
             GROUP BY b.type'
        )->getResultArray();
        $balances = array_column($balances, null, 'type');
        $salary = $this->db()->table('salary_slips')->select('COALESCE(SUM(total), 0) AS amount, COUNT(*) AS slips', false)
            ->where('status', 'pending')->get()->getRowArray();
        $advances = $this->db()->table('spendings')
            ->select("COALESCE(SUM(CASE WHEN kind = 'advance' THEN amount ELSE -amount END), 0) AS balance", false)
            ->get()->getRowArray();

        return [
            'payable'         => (float) ($balances['Payment']['balance'] ?? 0),
            'payableCount'    => (int) ($balances['Payment']['open_count'] ?? 0),
            'receivable'      => (float) ($balances['Receipt']['balance'] ?? 0),
            'receivableCount' => (int) ($balances['Receipt']['open_count'] ?? 0),
            'salaries'        => (float) $salary['amount'],
            'salariesCount'   => (int) $salary['slips'],
            'advances'        => (float) $advances['balance'],
        ];
    }

    private function vouchers(array $where, string $from, string $to, string $orderBy, int $limit): array
    {
        $rows = $this->db()->table('vouchers v')
            ->select('v.id, v.no, v.type, v.v_date, v.amount, v.party, v.description, h.name AS head_name, s.name AS sub_head_name')
            ->join('heads h', 'h.id = v.head_id', 'left')
            ->join('sub_heads s', 's.id = v.sub_head_id', 'left')
            ->where($where + ['v.v_date >=' => $from, 'v.v_date <=' => $to])
            ->orderBy($orderBy, 'DESC')->orderBy('v.created_at', 'DESC')
            ->limit($limit)
            ->get()->getResultArray();

        return array_map(fn ($r) => [
            'id'          => $r['id'],
            'no'          => $r['no'],
            'type'        => $r['type'],
            'date'        => $r['v_date'],
            'amount'      => (float) $r['amount'],
            'party'       => $r['party'],
            'description' => $r['description'] ?? '',
            'headName'    => $r['head_name'] ?? '',
            'subHeadName' => $r['sub_head_name'] ?? '',
        ], $rows);
    }

    /** @return array{in: float, out: float, net: float} */
    private static function amounts(array $row): array
    {
        $in = (float) ($row['cash_in'] ?? 0);
        $out = (float) ($row['cash_out'] ?? 0);
        return ['in' => $in, 'out' => $out, 'net' => round($in - $out, 2)];
    }

    private static function byActivity(array $a, array $b): int
    {
        return [$b['in'] + $b['out'], $a['name']] <=> [$a['in'] + $a['out'], $b['name']];
    }

    private function currency(): string
    {
        return (string) ((new SettingModel())->mapped()['currency'] ?? 'Rs');
    }

    private function db(): BaseConnection
    {
        return db_connect();
    }
}
