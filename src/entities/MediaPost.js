import { FirestoreEntity } from "../api/entities";

class MediaPostEntity extends FirestoreEntity {
  constructor() {
    super("media_posts");
  }

  // Example fields:
  // type: 'image' | 'video' | 'text'
  // title: string
  // description: string
  // media_urls: string[]
  // video_url: string
  // thumbnail_url: string
  // created_date: string (ISO)
  // views: number
  // likes: string[] (user IDs)
  // saves: string[] (user IDs)
  // shares: number
  // comments_disabled: boolean
  // is_pinned: boolean
  // is_featured: boolean
  // status: string ('published', 'draft', etc)

  async incrementView(postId, userId) {
    if (!postId) return;
    const post = await this.get(postId);
    if (!post) return;
    const viewers = Array.isArray(post.viewers) ? [...post.viewers] : [];
    if (userId) {
      if (!viewers.includes(userId)) {
        viewers.push(userId);
        const nextViews = Math.max((post.views || 0) + 1, viewers.length);
        await this.update(postId, { viewers, views: nextViews });
        return nextViews;
      }
      return post.views || viewers.length;
    }
    const nextViews = (post.views || 0) + 1;
    await this.update(postId, { views: nextViews });
    return nextViews;
  }

  async toggleLike(postId, userId) {
    const post = await this.get(postId);
    if (!post) return;
    const likes = post.likes || [];
    const index = likes.indexOf(userId);
    if (index === -1) {
      likes.push(userId);
    } else {
      likes.splice(index, 1);
    }
    await this.update(postId, { likes });
    return likes.includes(userId); // Return current state
  }
  async toggleDislike(postId, userId) {
    const post = await this.get(postId);
    if (!post) return;
    const dislikes = post.dislikes || [];
    const index = dislikes.indexOf(userId);
    if (index === -1) {
      dislikes.push(userId);
    } else {
      dislikes.splice(index, 1);
    }
    await this.update(postId, { dislikes });
    return dislikes.includes(userId); // Return current state
  }


  async toggleSave(postId, userId) {
    const post = await this.get(postId);
    if (!post) return;
    const saves = post.saves || [];
    const index = saves.indexOf(userId);
    if (index === -1) {
      saves.push(userId);
    } else {
      saves.splice(index, 1);
    }
    await this.update(postId, { saves });
    return saves.includes(userId); // Return current state
  }
}

export const MediaPost = new MediaPostEntity();
