from typing import Iterable, List, Tuple

from app.db.models import EndpointModel


def calculate_coverage(
    all_endpoints: List[EndpointModel],
    tested_endpoint_ids: Iterable[str],
) -> Tuple[float, float]:
    """
    Return (endpoint_coverage_pct, method_coverage_pct) based on spec endpoints
    and the set of endpoints exercised by a run batch.
    """
    if not all_endpoints:
        return 0.0, 0.0

    tested_set = set(tested_endpoint_ids)
    ep_map = {ep.id: ep for ep in all_endpoints}
    valid_tested_ids = [ep_id for ep_id in tested_set if ep_id in ep_map]

    endpoint_cov = round((len(valid_tested_ids) / len(all_endpoints)) * 100.0, 1)

    all_methods = {ep.method.upper() for ep in all_endpoints}
    tested_methods = {ep_map[ep_id].method.upper() for ep_id in valid_tested_ids}
    method_cov = (
        round((len(tested_methods) / len(all_methods)) * 100.0, 1)
        if all_methods
        else 0.0
    )

    return endpoint_cov, method_cov
