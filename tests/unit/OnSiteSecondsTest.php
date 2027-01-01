<?php

use App\Libraries\AttendanceReport;
use CodeIgniter\Test\CIUnitTestCase;

/** @internal */
final class OnSiteSecondsTest extends CIUnitTestCase
{
    private const START = 1767240000;

    private static function at(float $hour): string
    {
        return gmdate('Y-m-d H:i:s', self::START + (int) round($hour * 3600));
    }

    private static function point(float $hour, bool $inside = true, float $distance = 10, float $accuracy = 10): array
    {
        return ['captured_at' => self::at($hour), 'inside_boundary' => (int) $inside, 'distance_m' => $distance, 'accuracy' => $accuracy];
    }

    private static function hours(array $points, array $row = []): float
    {
        return AttendanceReport::onSiteSeconds($row + [
            'check_in_at' => self::at(0), 'check_in_inside' => 1, 'status' => 'completed', 'exceptions' => '',
            'check_out_at' => self::at(8), 'check_out_inside' => 1, 'check_out_distance_m' => 10, 'check_out_accuracy' => 10,
            'employee_shift_hours' => 8, 'project_radius_m' => 100,
        ], $points) / 3600;
    }

    private const AUTO = ['exceptions' => 'AUTO_CLOSED', 'check_out_inside' => 1];

    public function testCheckOutOnSiteCountsTheWholeSilence(): void
    {
        $this->assertSame(8.0, self::hours([self::point(5)]));
    }

    public function testSilenceBeforeAutoCloseCountsUpToOneHour(): void
    {
        $this->assertSame(8.0, self::hours([self::point(7.25)], self::AUTO));
        $this->assertSame(6.0, self::hours([self::point(5)], self::AUTO));
    }

    public function testPointAfterShiftEndProvesTheDayButAddsNoOvertime(): void
    {
        $this->assertSame(8.0, self::hours([self::point(5), self::point(8.5)], self::AUTO));
        $this->assertSame(8.0, self::hours([self::point(7.9), self::point(8.5, false, 900)], self::AUTO));
    }

    public function testCheckOutWithoutUsableLocationGetsTheMargin(): void
    {
        $none = ['check_out_inside' => null, 'check_out_distance_m' => null, 'check_out_accuracy' => null];
        $this->assertSame(8.0, self::hours([self::point(7.5)], $none));
        $this->assertSame(8.0, self::hours([self::point(7.5)], ['check_out_inside' => 0, 'check_out_distance_m' => 900, 'check_out_accuracy' => 800]));
    }

    public function testTimeKnownToBeOffSiteIsNotCounted(): void
    {
        $this->assertSame(5.0, self::hours([self::point(2), self::point(2, false, 900), self::point(5), self::point(5, true)]));
        $this->assertSame(0.0, self::hours([self::point(0, false, 900), self::point(7.9, false, 900)], self::AUTO));
    }

    public function testSilenceBeforeBeingSeenOutsideIsCapped(): void
    {
        $this->assertSame(3.0, self::hours([self::point(2), self::point(6, false, 900)], ['check_out_inside' => 0, 'check_out_distance_m' => 900]));
    }

    public function testOldReadingsAreJudgedWithTheirAccuracy(): void
    {
        $this->assertSame(8.0, self::hours([self::point(3, false, 130, 40)]));
        $this->assertSame(8.0, self::hours([self::point(3, false, 900, 800)]));
    }

    public function testOpenSessionStopsAtTheShiftLength(): void
    {
        $open = ['status' => 'active', 'check_out_at' => null, 'check_out_inside' => null];
        $this->assertSame(8.0, self::hours([self::point(8.6)], $open));
        $this->assertSame(3.0, self::hours([self::point(3)], $open));
    }
}
