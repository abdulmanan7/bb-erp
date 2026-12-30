<?php

namespace App\Controllers\Api\Mobile;

use App\Controllers\Api\BaseApiController;
use App\Libraries\Clock;
use App\Models\SettingModel;
use CodeIgniter\Database\BaseBuilder;
use CodeIgniter\HTTP\ResponseInterface;

/** Voucher list, detail and the heads to post to, for the admin and CEO. Creating uses Api\Vouchers::create. */
class Vouchers extends BaseApiController
{
    public function index(): ResponseInterface
    {
        $get = fn (string $key) => trim((string) $this->request->getGet($key));
        $q = $this->query();
        if (in_array($get('type'), ['Payment', 'Receipt'], true)) {
            $q->where('v.type', $get('type'));
        }
        if ($get('headId') !== '') {
            $q->where('v.head_id', $get('headId'));
        }
        if ($from = $this->date($get('from'))) {
            $q->where('v.v_date >=', $from);
        }
        if ($to = $this->date($get('to'))) {
            $q->where('v.v_date <=', $to);
        }
        if (($search = mb_substr($get('q'), 0, 100)) !== '') {
            $q->groupStart()->like('v.no', $search)->orLike('v.party', $search)->orLike('v.description', $search)->orLike('h.name', $search)->groupEnd();
        }
        return $this->paginate($q, fn ($r) => $this->map($r));
    }

    public function show(string $id): ResponseInterface
    {
        $row = $this->query()->where('v.id', $id)->get()->getRowArray();
        return $row ? $this->json(['voucher' => $this->map($row)]) : $this->fail('Voucher not found.', 404);
    }

    /** Every head with its sub-heads. An expense head makes a payment voucher, an income head a receipt. */
    public function heads(): ResponseInterface
    {
        $db = db_connect();
        $subs = [];
        foreach ($db->table('sub_heads')->orderBy('name')->get()->getResultArray() as $s) {
            $subs[$s['head_id']][] = ['id' => $s['id'], 'name' => $s['name']];
        }
        $heads = array_map(fn ($h) => [
            'id'          => $h['id'],
            'name'        => $h['name'],
            'type'        => $h['type'],
            'voucherType' => $h['type'] === 'Expense' ? 'Payment' : 'Receipt',
            'subHeads'    => $subs[$h['id']] ?? [],
        ], $db->table('heads')->orderBy('name')->get()->getResultArray());
        return $this->json(['currency' => (string) ((new SettingModel())->mapped()['currency'] ?? 'Rs'), 'heads' => $heads]);
    }

    private function query(): BaseBuilder
    {
        return db_connect()->table('vouchers v')
            ->select('v.*, h.name AS head_name, s.name AS sub_head_name')
            ->join('heads h', 'h.id = v.head_id', 'left')
            ->join('sub_heads s', 's.id = v.sub_head_id', 'left')
            ->orderBy('v.v_date', 'DESC')->orderBy('v.created_at', 'DESC');
    }

    private function map(array $r): array
    {
        return [
            'id'          => $r['id'],
            'no'          => $r['no'],
            'type'        => $r['type'],
            'date'        => $r['v_date'],
            'amount'      => (float) $r['amount'],
            'headId'      => $r['head_id'],
            'headName'    => $r['head_name'] ?? '',
            'subHeadId'   => $r['sub_head_id'],
            'subHeadName' => $r['sub_head_name'] ?? '',
            'party'       => $r['party'],
            'description' => $r['description'] ?? '',
            'attachment'  => $r['attachment'],
            'createdBy'   => $r['created_by'],
            'createdAt'   => Clock::iso($r['created_at'] ?? null),
        ];
    }
}
