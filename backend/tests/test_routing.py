import unittest

from app.routing.astar import find_route
from app.simulation.models import Point, WorldModel


def make_world(terrain: list[list[str]]) -> WorldModel:
    return WorldModel(
        width=len(terrain[0]),
        height=len(terrain),
        terrain=terrain,
        terrain_movement_costs={"sand": 1, "dune": 2, "rock": 3},
        spice_fields=[],
        settlements=[],
        water_stations=[],
        seed=42,
    )


def zero_risk(width: int, height: int):
    return tuple(tuple(0.0 for _ in range(width)) for _ in range(height))


class AStarRoutingTests(unittest.TestCase):
    def test_basic_path_includes_start_and_destination(self):
        world = make_world([["sand"] * 3 for _ in range(3)])
        result = find_route(world, Point(x=0, y=0), Point(x=2, y=1), zero_risk(3, 3), 10)
        self.assertEqual(result.status, "success")
        self.assertEqual(result.path[0], Point(x=0, y=0))
        self.assertEqual(result.path[-1], Point(x=2, y=1))
        self.assertEqual(result.steps, 3)
        self.assertEqual(result.estimated_water, 3)

    def test_route_goes_around_rock(self):
        world = make_world([["sand"] * 3, ["sand", "rock", "sand"], ["sand"] * 3])
        result = find_route(world, Point(x=0, y=1), Point(x=2, y=1), zero_risk(3, 3), 10)
        self.assertEqual(result.status, "success")
        self.assertNotIn(Point(x=1, y=1), result.path)
        self.assertEqual(result.steps, 4)

    def test_risk_weight_can_choose_a_longer_safer_route(self):
        world = make_world([["sand"] * 5 for _ in range(3)])
        risk = [list(row) for row in zero_risk(5, 3)]
        for x in range(1, 4):
            risk[1][x] = 0.99
        result = find_route(world, Point(x=0, y=1), Point(x=4, y=1), tuple(tuple(row) for row in risk), 10)
        self.assertEqual(result.status, "success")
        self.assertEqual(result.steps, 6)
        self.assertTrue(all(point.y != 1 for point in result.path[1:-1]))
        self.assertLess(result.risk_penalty, 2.0)

    def test_terrain_and_risk_costs_are_reported_separately(self):
        world = make_world([["sand", "dune"]])
        risk = ((0.0, 0.25),)
        result = find_route(world, Point(x=0, y=0), Point(x=1, y=0), risk, 1)
        self.assertEqual(result.terrain_cost, 2.0)
        self.assertAlmostEqual(result.risk_penalty, 0.5)
        self.assertAlmostEqual(result.total_cost, 2.5)
        self.assertEqual(result.path_risk[1].probability, 0.25)

    def test_exact_water_budget_succeeds_and_one_short_is_insufficient(self):
        world = make_world([["sand"] * 4])
        start, goal, risk = Point(x=0, y=0), Point(x=3, y=0), zero_risk(4, 1)
        exact = find_route(world, start, goal, risk, 3)
        short = find_route(world, start, goal, risk, 2)
        self.assertEqual(exact.status, "success")
        self.assertEqual(exact.estimated_water, 3)
        self.assertEqual(short.status, "insufficient_water")
        self.assertEqual(short.path, ())
        self.assertEqual(short.minimum_required_water, 3)

    def test_unreachable_when_rock_blocks_every_route(self):
        world = make_world([["sand", "rock", "sand"], ["sand", "rock", "sand"], ["sand", "rock", "sand"]])
        result = find_route(world, Point(x=0, y=1), Point(x=2, y=1), zero_risk(3, 3), 20)
        self.assertEqual(result.status, "unreachable")
        self.assertEqual(result.path, ())

    def test_start_at_destination_needs_no_water(self):
        world = make_world([["sand"]])
        point = Point(x=0, y=0)
        result = find_route(world, point, point, ((0.8,),), 0)
        self.assertEqual(result.status, "success")
        self.assertEqual(result.path, (point,))
        self.assertEqual(result.steps, 0)
        self.assertEqual(result.estimated_water, 0)
        self.assertEqual(result.total_cost, 0.0)

    def test_tie_breaking_is_deterministic(self):
        world = make_world([["sand"] * 4 for _ in range(4)])
        args = (world, Point(x=0, y=0), Point(x=3, y=3), zero_risk(4, 4), 10)
        first = find_route(*args)
        self.assertEqual(first, find_route(*args))
        self.assertEqual([point.model_dump() for point in first.path], [point.model_dump() for point in find_route(*args).path])

    def test_path_is_adjacent_in_bounds_and_never_crosses_rock(self):
        world = make_world([["sand", "dune", "sand"], ["sand", "rock", "sand"], ["sand"] * 3])
        result = find_route(world, Point(x=0, y=0), Point(x=2, y=0), zero_risk(3, 3), 10)
        self.assertEqual(result.status, "success")
        for point in result.path:
            self.assertTrue(0 <= point.x < world.width)
            self.assertTrue(0 <= point.y < world.height)
            self.assertNotEqual(world.terrain[point.y][point.x], "rock")
        for first, second in zip(result.path, result.path[1:]):
            self.assertEqual(abs(first.x - second.x) + abs(first.y - second.y), 1)
        self.assertEqual(result.steps, len(result.path) - 1)

    def test_invalid_coordinates_and_risk_grid_are_rejected(self):
        world = make_world([["sand", "sand"]])
        with self.assertRaises(ValueError):
            find_route(world, Point(x=0, y=0), Point(x=1, y=0), ((0.0,),), 2)
        with self.assertRaises(ValueError):
            find_route(world, Point(x=2, y=0), Point(x=1, y=0), zero_risk(2, 1), 2)


if __name__ == "__main__":
    unittest.main()
