package art

import "context"

// WorkPortfolioVisible applies the normal Art visibility rules without opening any media.
func (s *Service) WorkPortfolioVisible(ctx context.Context, viewer, author int64, postID *int64) (bool, error) {
	if postID != nil {
		var visible bool
		err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM art_posts p JOIN users u ON u.id=p.author_id
		 WHERE p.id=$2 AND u.id=$3 AND NOT p.nsfw AND `+VisiblePostSQL+`)`, viewer, *postID, author).Scan(&visible)
		return visible, err
	}
	var visible bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM users u WHERE u.id=$2 AND `+VisibleUserSQL+`)`, viewer, author).Scan(&visible)
	return visible, err
}
