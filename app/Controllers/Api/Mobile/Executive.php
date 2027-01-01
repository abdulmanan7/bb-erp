<?php

namespace App\Controllers\Api\Mobile;

use App\Controllers\Api\BaseApiController;
use App\Libraries\AttendanceRoster;
use App\Libraries\ExecutiveSummary;
use CodeIgniter\HTTP\ResponseInterface;

class Executive extends BaseApiController
{
    public function summary(): ResponseInterface
    {
        $range = $this->range();
        return $range === null
            ? $this->fail('The end date cannot be before the start date.')
            : $this->json((new ExecutiveSummary())->summary(...$range));
    }

    public function head(string $id): ResponseInterface
    {
        $range = $this->range();
        if ($range === null) {
            return $this->fail('The end date cannot be before the start date.');
        }
        $detail = (new ExecutiveSummary())->head($id, ...$range);
        return $detail ? $this->json($detail) : $this->fail('Account head not found.', 404);
    }

    /** What makes up one "outstanding" figure: receivable, payable, salaries or advances. */
    public function outstanding(string $kind): ResponseInterface
    {
        $detail = (new ExecutiveSummary())->outstandingDetail($kind);
        return $detail ? $this->json($detail) : $this->fail('Breakdown not found.', 404);
    }

    /** @return array{0: string, 1: string}|null the requested range (default: this month so far), or null when reversed */
    private function range(): ?array
    {
        $today = AttendanceRoster::today();
        $from = $this->date($this->request->getGet('from')) ?? substr($today, 0, 8) . '01';
        $to = $this->date($this->request->getGet('to')) ?? $today;
        return $to < $from ? null : [$from, $to];
    }
}
