<?php

namespace App\Controllers\Api\Mobile;

use App\Controllers\Api\BaseApiController;
use App\Libraries\Clock;
use App\Models\AnnouncementModel;
use CodeIgniter\HTTP\ResponseInterface;

/** Announcements and notifications already sent, by anyone, with how many people have read them. */
class Updates extends BaseApiController
{
    public function announcements(): ResponseInterface
    {
        $db = db_connect();
        $query = $db->table('announcements a')
            ->select("a.*,
                (SELECT COUNT(*) FROM notifications n WHERE n.reference_type = 'announcement' AND n.reference_id = a.id) AS recipient_count,
                (SELECT COUNT(*) FROM announcement_reads r WHERE r.announcement_id = a.id) AS read_count", false)
            ->orderBy('a.created_at', 'DESC');
        if (in_array($status = $this->request->getGet('status'), ['draft', 'published'], true)) {
            $query->where('a.status', $status);
        }
        return $this->paginate($query, fn ($r) => AnnouncementModel::map($r) + [
            'recipientCount' => (int) $r['recipient_count'],
            'readCount'      => (int) $r['read_count'],
        ]);
    }

    /** One entry per notification sent from the app or web, grouped from each recipient's copy. */
    public function notifications(): ResponseInterface
    {
        $query = db_connect()->table('notifications')
            ->select('reference_id, MAX(title) AS title, MAX(body) AS body, MAX(created_by) AS created_by, MIN(created_at) AS sent_at,
                COUNT(*) AS recipient_count, SUM(read_at IS NOT NULL) AS read_count', false)
            ->where('reference_type', 'message')
            ->groupBy('reference_id')
            ->orderBy('sent_at', 'DESC');
        return $this->paginate($query, fn ($r) => [
            'id'             => $r['reference_id'],
            'title'          => $r['title'],
            'message'        => $r['body'] ?? '',
            'createdBy'      => $r['created_by'],
            'sentAt'         => Clock::iso($r['sent_at']),
            'recipientCount' => (int) $r['recipient_count'],
            'readCount'      => (int) $r['read_count'],
        ]);
    }
}
